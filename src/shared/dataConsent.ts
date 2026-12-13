// Permission to license a contributor's Sidekick sessions to AI labs.
//
// The web Tasks Hub asks a similar question (data_commercialization_consent),
// but Sidekick contributors never see it, so their uploads carried
// consent.granted = null. The popup now asks this one and saves the answer on
// drafted-accounts/{email}. Every upload reads it from there.
//
// DRAFT: the wording below needs Drafted's legal sign-off before release. While
// the version ends in "-draft", an export that requires a released version will
// not count these answers. When the text is approved, drop "-draft" from the
// version: everyone is asked again, because the version changed.

export const SIDEKICK_CONSENT_VERSION = 'sidekick-v1-draft';

export const SIDEKICK_CONSENT_TITLE = 'Can Drafted license your sessions?';

export const SIDEKICK_CONSENT_POINTS = [
  'Drafted may license the sessions you submit to AI companies and research labs, to train and test AI models. A session includes its screenshots, page text and addresses, clicks, typing in work fields, and timing.',
  'Your name and email are not included. Sessions carry a random ID, and may carry your university and major.',
  "Screenshots can show other people's names, photos or messages when they are on your screen. Pause Sidekick on anything private.",
  'This covers sessions you have already submitted and the ones you submit next. You can change your answer at any time in Sidekick settings. Sessions already delivered to a lab stay with that lab.',
  'Saying no does not stop you from using Sidekick.',
];

export interface ConsentSnapshot {
  version: string | null;
  granted: boolean | null;
  accepted_at: string | null;
}

interface AccountConsentFields {
  sidekick_data_consent?: unknown;
  sidekick_data_consented_at?: unknown;
  sidekick_data_consent_version?: unknown;
  data_commercialization_consent?: unknown;
  data_commercialization_consented_at?: unknown;
  data_commercialization_consent_version?: unknown;
}

const text = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);

/** The consent block every upload carries, read from the account at upload time.
 *  A Sidekick answer wins. Without one, the Tasks Hub answer applies, as it did
 *  before. granted stays null only for someone never asked either question.
 *  version and accepted_at describe the answer that applied. */
export function consentSnapshot(
  account: AccountConsentFields | null | undefined,
  tasksHubVersion: string,
): ConsentSnapshot {
  if (typeof account?.sidekick_data_consent === 'boolean') {
    return {
      version: text(account.sidekick_data_consent_version),
      granted: account.sidekick_data_consent,
      accepted_at: text(account.sidekick_data_consented_at),
    };
  }
  return {
    version: text(account?.data_commercialization_consent_version) ?? tasksHubVersion,
    granted:
      typeof account?.data_commercialization_consent === 'boolean'
        ? account.data_commercialization_consent
        : null,
    accepted_at: text(account?.data_commercialization_consented_at),
  };
}

/** What the popup saves on drafted-accounts/{email} when the person answers. */
export function sidekickConsentFields(granted: boolean, now: Date = new Date()) {
  return {
    sidekick_data_consent: granted,
    sidekick_data_consented_at: now.toISOString(),
    sidekick_data_consent_version: SIDEKICK_CONSENT_VERSION,
  };
}

/** The popup asks until this device has saved an answer to the current text. */
export function needsSidekickConsent(answeredVersion: string | null | undefined): boolean {
  return answeredVersion !== SIDEKICK_CONSENT_VERSION;
}
