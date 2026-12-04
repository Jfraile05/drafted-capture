// How much of a session was real work, and whether it passes the export gate.
// Idle time is measured exactly like long_gap_share in the platform's review
// (drafted-platform functions/sidekickReview.js idleTime), so both agree.
import type { SessionGoal } from './goals';
import type { OutcomeCheck } from './outcomes';
import type { Action, Step } from './types';

/** A stretch this long with no action by the person is idle. */
export const LONG_GAP_MS = 2 * 60_000;
/** Timer screenshots come every 2 s while recording, so a longer gap with no
 *  step at all means the recording was paused. Paused time is left out. */
export const PAUSE_MS = 60_000;

/** Timer screenshots and waits are taken by Sidekick, not done by the person. */
export function isRealAction(action: Pick<Action, 'type'>): boolean {
  return action.type !== 'screenshot' && action.type !== 'wait';
}

type Timed = Pick<Step, 'timestamp' | 'action'>;

/** Recorded time, and the part spent in long stretches between the person's
 *  own actions: LONG_GAP_MS, or half the recording if that is shorter. */
export function idleTime(steps: Timed[]): { recordedMs: number; idleMs: number } {
  const timed = steps
    .filter((step) => Number.isFinite(step.timestamp))
    .sort((a, b) => a.timestamp - b.timestamp);
  const stretches: number[] = [];
  let recordedMs = 0;
  let stretch = 0;
  for (let i = 1; i < timed.length; i++) {
    const gap = timed[i].timestamp - timed[i - 1].timestamp;
    const paused = gap > PAUSE_MS;
    if (!paused) {
      recordedMs += gap;
      stretch += gap;
    }
    if (paused || timed[i].action.type !== 'screenshot') {
      stretches.push(stretch);
      stretch = 0;
    }
  }
  stretches.push(stretch);
  const longGapMs = Math.min(LONG_GAP_MS, recordedMs / 2);
  const idleMs = stretches.filter((s) => s >= longGapMs).reduce((sum, s) => sum + s, 0);
  return { recordedMs, idleMs };
}

export interface ActivitySummary {
  /** Share of recorded time spent idle, 0 to 1, two decimals. */
  idle_share: number;
  real_action_count: number;
  real_actions_per_active_min: number;
  /** Active (unpaused) time minus idle time: what an active-time rate would pay for. */
  active_non_idle_ms: number;
}

export function activitySummary(steps: Timed[], activeMs: number): ActivitySummary {
  const { recordedMs, idleMs } = idleTime(steps);
  const real = steps.filter((step) => isRealAction(step.action)).length;
  return {
    idle_share: recordedMs > 0 ? Math.round((idleMs / recordedMs) * 100) / 100 : 0,
    real_action_count: real,
    real_actions_per_active_min:
      activeMs > 0 ? Math.round((real / (activeMs / 60_000)) * 10) / 10 : 0,
    active_non_idle_ms: Math.max(0, activeMs - idleMs),
  };
}

export const EXPORT_GATE = { maxIdleShare: 0.3, minRealActions: 20, minActiveMs: 2 * 60_000 };

export interface ExportGate {
  passed: boolean;
  reasons: string[];
}

/** Advisory, written on upload. The exporter checks again on the server, and
 *  checks consent, which this does not. */
export function exportGate(
  goal: SessionGoal | null | undefined,
  outcome: OutcomeCheck | null,
  activity: ActivitySummary,
  activeMs: number,
): ExportGate {
  const reasons: string[] = [];
  if (!goal) reasons.push('no_goal');
  else if (outcome?.status !== 'reached') reasons.push('outcome_not_reached');
  if (activity.idle_share >= EXPORT_GATE.maxIdleShare) reasons.push('idle_share_too_high');
  if (activity.real_action_count < EXPORT_GATE.minRealActions) reasons.push('too_few_actions');
  if (activeMs < EXPORT_GATE.minActiveMs) reasons.push('too_short');
  return { passed: reasons.length === 0, reasons };
}
