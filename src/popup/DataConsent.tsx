import { doc, setDoc } from 'firebase/firestore';
import { useState } from 'react';
import Brand from '../shared/Brand';
import {
  SIDEKICK_CONSENT_POINTS,
  SIDEKICK_CONSENT_TITLE,
  SIDEKICK_CONSENT_VERSION,
  sidekickConsentFields,
} from '../shared/dataConsent';
// @ts-expect-error - vendored JS module, no types
import { db } from '../vendor/seeker/firebaseInit.js';

/** Asks whether Drafted may license this person's sessions, and saves the answer
 *  on their Drafted account, where every upload reads it. */
export default function DataConsent({
  email,
  onSaved,
}: {
  email: string;
  onSaved: (version: string) => void;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const answer = async (granted: boolean) => {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      await setDoc(
        doc(db, 'drafted-accounts', email.toLowerCase().trim()),
        sidekickConsentFields(granted),
        { merge: true },
      );
      onSaved(SIDEKICK_CONSENT_VERSION);
    } catch {
      setError('Your answer was not saved. Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="view-in flex flex-col px-5 pb-5 pt-4">
      <header>
        <Brand size="text-[32px]" />
        <h1 className="mt-6 text-base font-semibold text-text">{SIDEKICK_CONSENT_TITLE}</h1>
      </header>

      <ul className="mt-4 list-disc space-y-2 pl-4 text-xs leading-relaxed text-text-muted">
        {SIDEKICK_CONSENT_POINTS.map((point) => (
          <li key={point}>{point}</li>
        ))}
      </ul>

      {error && <p className="mt-3 text-xs text-coral">{error}</p>}

      <div className="mt-5 flex gap-2">
        <button
          type="button"
          onClick={() => void answer(true)}
          disabled={saving}
          className="btn-primary flex-1"
        >
          Yes, license them
        </button>
        <button
          type="button"
          onClick={() => void answer(false)}
          disabled={saving}
          className="btn-ghost flex-1 text-text-muted"
        >
          No thanks
        </button>
      </div>
    </div>
  );
}
