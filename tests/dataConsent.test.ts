import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import './stubs/chrome';
import {
  SIDEKICK_CONSENT_VERSION,
  consentSnapshot,
  needsSidekickConsent,
  sidekickConsentFields,
} from '../src/shared/dataConsent';
import { submitSessionToDrafted } from '../src/shared/submitToDrafted';
import type { Session } from '../src/shared/types';
import { auth, backend } from './stubs/backend';
import { __reset, putScreenshot } from './stubs/db';

const ACCOUNT = 'drafted-accounts/student@example.invalid';

const session = (): Session => ({
  id: 'consent-session', source: 'human', started_at: 1000, ended_at: 5000,
  environment: { os: 'Mac', browser: 'Chrome', display_width: 800, display_height: 600, device_pixel_ratio: 1, user_agent: 'Chrome', browser_version: '1', locale: 'en', timezone: 'UTC' },
  steps: [{ index: 0, timestamp: 2000, action: { type: 'click', coordinate: [20, 30] }, screenshot: { hash: 'frame', width: 800, height: 600, dpr: 1 }, dom: null, annotation: null }],
  segments: [],
  outcome: { total_steps: 1, total_duration_ms: 4000, tabs_touched: 1, domains_touched: [] },
  metadata: { extension_version: '1.0.28', owner_uid: 'student', drafted_project_id: 'project-one', drafted_org_id: 'org-one', created_at: '2026-12-03' },
});

async function uploadedConsent(account: Record<string, unknown>) {
  backend.records.set(ACCOUNT, account);
  const result = await submitSessionToDrafted(session());
  return backend.records.get(`credential_tasks/${result.taskId}`).consent;
}

beforeEach(async (t) => {
  __reset();
  backend.records.clear();
  backend.uploads.length = 0;
  backend.files.clear();
  auth.currentUser.uid = 'student';
  await putScreenshot('frame', new Blob(['image bytes'], { type: 'image/png' }));
  t.mock.method(console, 'error', () => {});
});

describe('consent on every upload', () => {
  it('records a yes from the Sidekick popup with its version and time', async () => {
    const answered = sidekickConsentFields(true, new Date('2026-12-03T10:00:00.000Z'));
    assert.deepEqual(await uploadedConsent(answered), {
      version: SIDEKICK_CONSENT_VERSION,
      granted: true,
      accepted_at: '2026-12-03T10:00:00.000Z',
    });
  });

  it('records a no as granted false, not null', async () => {
    const consent = await uploadedConsent(sidekickConsentFields(false, new Date('2026-12-03T10:00:00.000Z')));
    assert.equal(consent.granted, false);
    assert.equal(consent.accepted_at, '2026-12-03T10:00:00.000Z');
  });

  it('lets the Sidekick answer win over a Tasks Hub yes', async () => {
    const consent = await uploadedConsent({
      data_commercialization_consent: true,
      data_commercialization_consented_at: '2026-10-01T00:00:00.000Z',
      data_commercialization_consent_version: 'v1.0',
      ...sidekickConsentFields(false, new Date('2026-12-03T10:00:00.000Z')),
    });
    assert.equal(consent.granted, false);
    assert.equal(consent.version, SIDEKICK_CONSENT_VERSION);
  });

  it('keeps the Tasks Hub answer, with its own version, for someone not asked in Sidekick yet', async () => {
    assert.deepEqual(
      await uploadedConsent({
        data_commercialization_consent: true,
        data_commercialization_consented_at: '2026-10-01T00:00:00.000Z',
        data_commercialization_consent_version: 'v1.0',
      }),
      { version: 'v1.0', granted: true, accepted_at: '2026-10-01T00:00:00.000Z' },
    );
  });

  it('leaves granted null only for someone never asked either question', async () => {
    assert.deepEqual(await uploadedConsent({}), { version: 'test', granted: null, accepted_at: null });
  });
});

describe('consent helpers', () => {
  it('ignores values that are not a real answer', () => {
    assert.deepEqual(
      consentSnapshot({ sidekick_data_consent: 'yes', data_commercialization_consent: 1 }, 'v1.0'),
      { version: 'v1.0', granted: null, accepted_at: null },
    );
    assert.deepEqual(consentSnapshot(undefined, 'v1.0'), { version: 'v1.0', granted: null, accepted_at: null });
  });

  it('asks until this device saved an answer to the current text', () => {
    assert.equal(needsSidekickConsent(null), true);
    assert.equal(needsSidekickConsent(undefined), true);
    assert.equal(needsSidekickConsent('an-older-version'), true);
    assert.equal(needsSidekickConsent(SIDEKICK_CONSENT_VERSION), false);
  });

  it('saves the answer, the time and the text version on the account', () => {
    assert.deepEqual(sidekickConsentFields(true, new Date('2026-12-03T10:00:00.000Z')), {
      sidekick_data_consent: true,
      sidekick_data_consented_at: '2026-12-03T10:00:00.000Z',
      sidekick_data_consent_version: SIDEKICK_CONSENT_VERSION,
    });
  });
});
