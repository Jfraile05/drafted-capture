import { GraduationCap, PaperPlaneTilt } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import type { Session } from '../shared/types';
import { isSovereignWorkspace, sendReviewedToBrowser } from './browserHandoff';
import { discoverPrivateJobs, sendReviewedToPrivateJob, type PrivateDestination } from './privateHandoff';
import { reviewedSegment, validateConnection, type SovereignConnection } from './sovereignBoundary';

type Destination =
  | { kind: 'private'; job: PrivateDestination }
  | { kind: 'browser'; tabId: number; title: string }
  | { kind: 'connected'; connection: SovereignConnection };

function destinationKey(target: Destination) {
  if (target.kind === 'private') return target.job.origin + '/' + target.job.id;
  if (target.kind === 'browser') return 'browser:' + target.tabId;
  return 'connected:' + target.connection.job_id;
}

function destinationName(target: Destination) {
  if (target.kind === 'private') return target.job.name + ' · ' + new URL(target.job.origin).host;
  if (target.kind === 'browser') return target.title + ' · Browser workspace';
  return target.connection.job_id + ' · Connected job';
}

async function sendToConnectedJob(connection: SovereignConnection, session: Session, segmentId: string) {
  validateConnection(connection);
  const body = JSON.stringify(reviewedSegment(session, segmentId, connection.approved_origins));
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body));
  const stable = Array.from(new Uint8Array(hash), (part) => part.toString(16).padStart(2, '0')).join('');
  const response = await fetch(new URL(`/v1/jobs/${connection.job_id}/capture`, connection.endpoint), {
    method: 'POST', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(12000),
    headers: {
      Authorization: `Bearer ${connection.access_token}`,
      'Content-Type': 'application/json', 'Idempotency-Key': `capture:${stable}`,
    },
    body,
  });
  if (!response.ok) {
    throw new Error(`Sidekick did not accept the segment (${response.status}). Check the allowed sites and connection expiry.`);
  }
  const receipt = await response.json();
  if (!Array.isArray(receipt.evidence_ids) || receipt.evidence_ids.length !== 1) {
    throw new Error('Sidekick did not confirm a saved example. You can retry this segment.');
  }
}

export function SovereignUpload({ session }: { session: Session }) {
  const [connection, setConnection] = useState<SovereignConnection | null>(null);
  const [connectionText, setConnectionText] = useState('');
  const [segmentId, setSegmentId] = useState('');
  const [destinationId, setDestinationId] = useState('');
  const [discovered, setDiscovered] = useState<Destination[]>([]);
  const [consentKey, setConsentKey] = useState('');
  const [status, setStatus] = useState('');
  const [receipt, setReceipt] = useState<{ jobName: string; reviewUrl: string }>();
  const [busy, setBusy] = useState(false);
  const segment = session.segments.find((item) => item.id === segmentId) ?? session.segments[0];
  const destinations: Destination[] = connection
    ? [...discovered, { kind: 'connected', connection }]
    : discovered;
  const destination = destinations.find((item) => destinationKey(item) === destinationId);
  const key = destination && segment
    ? JSON.stringify([session.id, session.sync?.revision, segment, destinationKey(destination)])
    : '';
  const consent = Boolean(key && consentKey === key);

  async function refresh() {
    setBusy(true);
    setStatus('');
    setConsentKey('');
    try {
      const tabs = await chrome.tabs.query({});
      const local = await discoverPrivateJobs(tabs);
      setDiscovered([
        ...local.map((job): Destination => ({ kind: 'private', job })),
        ...tabs.flatMap((tab): Destination[] =>
          tab.id != null && isSovereignWorkspace(tab.url)
            ? [{ kind: 'browser', tabId: tab.id, title: tab.title || 'Sovereign' }]
            : []
        ),
      ]);
      const stored = (await chrome.storage.session.get('sovereign_connection')).sovereign_connection;
      setConnection(stored?.expires > Date.now() / 1000 ? stored : null);
    } catch {
      setStatus('Could not find open Sovereign workspaces. Refresh to retry.');
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    setConsentKey('');
    setReceipt(undefined);
    setStatus('');
  }, [key]);

  async function connect() {
    try {
      const value = validateConnection(JSON.parse(connectionText));
      await chrome.storage.session.set({ sovereign_connection: value });
      setConnection(value);
      setConnectionText('');
      setDestinationId(destinationKey({ kind: 'connected', connection: value }));
    } catch (error) {
      setStatus((error as Error).message);
    }
  }

  async function send() {
    if (!destination || !segment || !consent || busy) return;
    setBusy(true);
    setReceipt(undefined);
    setStatus('Sending reviewed segment…');
    try {
      if (destination.kind === 'private') {
        const payload = reviewedSegment(session, segment.id, destination.job.approvedOrigins);
        const result = await sendReviewedToPrivateJob(destination.job, payload);
        setReceipt({ jobName: destination.job.name, reviewUrl: result.reviewUrl });
        setStatus('');
      } else if (destination.kind === 'connected') {
        await sendToConnectedJob(destination.connection, session, segment.id);
        setStatus('Saved to the connected job. Verify the demonstrated outcome in Sidekick.');
      } else {
        const origins = [...new Set(session.steps
          .filter((step) => step.index >= segment.start_index && step.index <= segment.end_index)
          .map((step) => new URL(step.origin.url).origin))];
        const receipt = await sendReviewedToBrowser(destination.tabId, reviewedSegment(session, segment.id, origins));
        setStatus(`Saved ${receipt.steps ?? 0} workflow steps. Review and test the example in the browser workspace.`);
      }
      setConsentKey('');
    } catch (error) {
      setStatus((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="shrink-0 border-b border-white/[0.06] px-4 py-3"
      onToggle={(event) => {
        setConsentKey('');
        if (event.currentTarget.open && !busy) void refresh();
      }}>
      <summary className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-green-ink">
        <GraduationCap size={16} />Use with Sidekick
      </summary>
      <div className="mt-3 max-h-[50vh] space-y-3 overflow-y-auto px-1 pb-1 text-xs text-text-muted">
        <p>Choose a reviewed segment and where to send it as teaching evidence. Each send requires your approval.</p>
        <label className="field-label" htmlFor="sovereign-segment">Reviewed segment</label>
        <select id="sovereign-segment" className="field" value={segment?.id ?? ''}
          disabled={busy} onChange={(event) => setSegmentId(event.target.value)}>
          {session.segments.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
        <p>{segment
          ? `${segment.end_index - segment.start_index + 1} events. Shares only this segment and removes screenshots, sensitive inputs, and URL query strings.`
          : 'Create and label a segment first.'}</p>
        <label className="field-label" htmlFor="sovereign-destination">Destination</label>
        <select id="sovereign-destination" className="field" disabled={busy}
          value={destination ? destinationKey(destination) : ''}
          onChange={(event) => setDestinationId(event.target.value)}>
          <option value="">Choose a destination</option>
          {destinations.map((target) => (
            <option key={destinationKey(target)} value={destinationKey(target)}>
              {destinationName(target)}
            </option>
          ))}
        </select>
        {!destinations.some((target) => target.kind === 'private') && (
          <p>For a private job, pair your Sovereign tab at localhost:8788, keep it open, and refresh destinations.</p>
        )}
        <button type="button" className="text-green-ink" disabled={busy} onClick={() => void refresh()}>Refresh destinations</button>
        <label className="flex items-start gap-2">
          <input type="checkbox" checked={consent} disabled={!key || busy}
            onChange={(event) => setConsentKey(event.target.checked ? key : '')} />
          I reviewed this segment and approve sending it to the selected destination.
        </label>
        <button type="button" className="btn-secondary flex items-center gap-2"
          disabled={busy || !consent} onClick={() => void send()}>
          <PaperPlaneTilt size={14} />Send reviewed example
        </button>
        {status && <p role="status">{status}</p>}
        {receipt && (
          <div className="surface-pressed space-y-2 p-3">
            <p role="status">Teaching evidence saved to {receipt.jobName}. Verify the demonstrated outcome in Teach.</p>
            <a className="btn-secondary inline-flex" href={receipt.reviewUrl}
              target="_blank" rel="noreferrer">Open in Sidekick Teach</a>
          </div>
        )}
        <details>
          <summary className="cursor-pointer">Connect a hosted private job</summary>
          {connection ? (
            <button className="text-text-muted" type="button" disabled={busy}
              onClick={async () => {
                await chrome.storage.session.remove('sovereign_connection');
                setConnection(null);
              }}>Disconnect locally</button>
          ) : (
            <>
              <label className="field-label" htmlFor="sovereign-connection">Connection JSON from your Sovereign workspace</label>
              <textarea id="sovereign-connection" className="field font-mono text-xs" rows={3}
                value={connectionText} onChange={(event) => setConnectionText(event.target.value)} />
              <button className="btn-secondary" type="button" disabled={busy || !connectionText.trim()}
                onClick={() => void connect()}>Connect job</button>
            </>
          )}
        </details>
      </div>
    </details>
  );
}
