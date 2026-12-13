import assert from 'node:assert/strict';
import { test } from 'node:test';
import { discoverPrivateJobs, sendReviewedToPrivateJob } from '../src/enterprise/privateHandoff';
import type { reviewedSegment } from '../src/enterprise/sovereignBoundary';

const origin = 'http://127.0.0.1:8788';
const id = 'deployment_' + 'a'.repeat(32);
const job = { id, name: 'Support', approved_origins: ['https://support.example.test'] };
const receipt = {
  verification: 'required',
  evidence_ids: ['evidence_' + 'b'.repeat(32)],
  browser_demo_ids: ['demo_' + 'c'.repeat(32)],
};

test('paired loopback destinations are unique and stale tabs cannot receive examples', async () => {
  let url = origin + '/';
  const calls: unknown[][] = [];
  let response = { status: 200, receipt };
  Object.assign(globalThis, { chrome: {
    tabs: { get: async () => ({ url }) },
    scripting: { executeScript: async ({ args }: { args: unknown[] }) => {
      calls.push(args);
      return [{ result: args.length === 1
        ? { schema: 'sidekick.capture.destinations.v1', jobs: [job] }
        : response }];
    } },
  } });
  const targets = await discoverPrivateJobs([
    { id: 2, url }, { id: 3, url }, { id: 4, url: 'http://127.0.0.1:7777/' },
    { id: 5, url: 'https://other.example/' },
  ] as chrome.tabs.Tab[]);
  assert.equal(targets.length, 1);
  assert.equal(calls.length, 2);
  const payload = { id: 'segment', steps: [], segments: [] } as unknown as ReturnType<typeof reviewedSegment>;
  response = { status: 0, receipt };
  await assert.rejects(() => sendReviewedToPrivateJob(targets[0], payload), /recover its receipt/);
  response = { status: 200, receipt };
  const first = await sendReviewedToPrivateJob(targets[0], payload);
  assert.deepEqual(await sendReviewedToPrivateJob(targets[0], payload), first);
  assert.deepEqual(calls[2], calls[3]);
  assert.deepEqual(calls[3], calls[4]);
  assert.equal(first.reviewUrl, origin + '/?review_capture=' + id + '&evidence=' + receipt.evidence_ids[0]);
  response = { status: 200, receipt: { ...receipt, browser_demo_ids: [] } };
  await assert.rejects(() => sendReviewedToPrivateJob(targets[0], payload), /did not confirm/);
  url = 'https://other.example/';
  await assert.rejects(() => sendReviewedToPrivateJob(targets[0], payload), /tab has changed/);
  assert.equal(calls.length, 6);
});
