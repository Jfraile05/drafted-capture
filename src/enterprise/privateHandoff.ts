import type { reviewedSegment } from './sovereignBoundary';

const deploymentId = /^deployment_[a-f0-9]{32}$/;
const evidenceId = /^evidence_[a-f0-9]{32}$/;
const demoId = /^demo_[a-f0-9]{32}$/;

export interface PrivateDestination {
  tabId: number;
  origin: string;
  id: string;
  name: string;
  approvedOrigins: string[];
}

function privateOrigin(value?: string): string | undefined {
  try {
    const url = new URL(value ?? '');
    if (url.protocol === 'http:' && url.port === '8788'
      && ['127.0.0.1', 'localhost'].includes(url.hostname)
      && !url.username && !url.password && ['/', '/setup'].includes(url.pathname)) {
      return url.origin;
    }
  } catch {
    // Tabs without a usable HTTP URL can't be a private destination.
  }
}

export async function discoverPrivateJobs(tabs: chrome.tabs.Tab[]): Promise<PrivateDestination[]> {
  const matches = await Promise.all(tabs.map(async (tab) => {
    const origin = privateOrigin(tab.url);
    if (!origin || tab.id == null) return [];
    const tabId = tab.id;
    try {
      const [result] = await chrome.scripting.executeScript({
        target: { tabId },
        args: [origin],
        func: async (expectedOrigin: string) => {
          if (location.origin !== expectedOrigin) return null;
          const response = await fetch('/v1/capture-destinations', {
            credentials: 'same-origin', redirect: 'error', cache: 'no-store',
            signal: AbortSignal.timeout(4000),
          });
          return response.ok ? await response.json() : null;
        },
      });
      const value = result?.result;
      if (value?.schema !== 'sidekick.capture.destinations.v1' || !Array.isArray(value.jobs)) {
        return [];
      }
      const jobs = value.jobs as { id?: unknown; name?: unknown; approved_origins?: unknown }[];
      return jobs.flatMap((job): PrivateDestination[] =>
        typeof job?.id === 'string' && deploymentId.test(job.id)
        && typeof job.name === 'string' && job.name.trim() && Array.isArray(job.approved_origins)
        && job.approved_origins.every((item: unknown) => typeof item === 'string')
          ? [{ tabId, origin, id: job.id, name: job.name, approvedOrigins: job.approved_origins }]
          : []
      );
    } catch {
      return [];
    }
  }));
  const unique = new Map<string, PrivateDestination>();
  for (const job of matches.flat()) unique.set(job.origin + '/' + job.id, job);
  return [...unique.values()];
}

export async function sendReviewedToPrivateJob(
  target: PrivateDestination, payload: ReturnType<typeof reviewedSegment>,
) {
  const tab = await chrome.tabs.get(target.tabId);
  if (privateOrigin(tab.url) !== target.origin || !deploymentId.test(target.id)) {
    throw new Error('The private workspace tab has changed. Refresh destinations and choose it again.');
  }
  const body = JSON.stringify(payload);
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body));
  const stable = Array.from(new Uint8Array(hash), (part) => part.toString(16).padStart(2, '0')).join('');
  const [response] = await chrome.scripting.executeScript({
    target: { tabId: target.tabId },
    args: [target.origin, target.id, body, `capture:${stable}`],
    func: async (origin: string, id: string, body: string, key: string) => {
      if (location.origin !== origin) return { status: 0 };
      try {
        const response = await fetch(`/v1/deployments/${id}/recordings/session`, {
          method: 'POST', credentials: 'same-origin', redirect: 'error',
          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
          signal: AbortSignal.timeout(12000), body,
        });
        return { status: response.status, receipt: response.ok ? await response.json() : null };
      } catch {
        return { status: 0 };
      }
    },
  });
  const result = response?.result;
  if (!result?.status) throw new Error('Could not confirm the save. Retry the same segment to recover its receipt.');
  if (result.status === 401) throw new Error('Pair the private Sovereign workspace again, then retry.');
  if (result.status !== 200) {
    throw new Error('The private job could not accept this segment. Check that the job is ready and the recorded sites are approved.');
  }
  const receipt = result.receipt;
  if (receipt?.verification !== 'required' || !Array.isArray(receipt.evidence_ids)
    || receipt.evidence_ids.length !== 1 || !receipt.evidence_ids.every((id: unknown) => typeof id === 'string' && evidenceId.test(id))
    || !Array.isArray(receipt.browser_demo_ids) || receipt.browser_demo_ids.length !== 1
    || !receipt.browser_demo_ids.every((id: unknown) => typeof id === 'string' && demoId.test(id))) {
    throw new Error('Sovereign did not confirm saved teaching evidence. You can retry this segment.');
  }
  const savedEvidence = receipt.evidence_ids[0] as string;
  const reviewUrl = new URL('/', target.origin);
  reviewUrl.searchParams.set('review_capture', target.id);
  reviewUrl.searchParams.set('evidence', savedEvidence);
  return { reviewUrl: reviewUrl.href };
}
