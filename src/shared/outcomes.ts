// Did a session reach the outcome its goal asks for? Read from page addresses,
// titles and the element each step acted on. No screenshots are read.
import { type DoneCheck, type SessionGoal, goalDoneChecks } from './goals';
import type { Step } from './types';
import { siteForOrigin } from './urlCategories';

export type OutcomeStatus = 'reached' | 'not_reached';

export interface OutcomeCheck {
  status: OutcomeStatus;
  /** Which signal matched, for review and for tuning the checks. */
  signal: string | null;
  /** The first step where it matched. */
  step_index: number | null;
}

/** A signal finds the first step where it shows, if any. */
type Signal = { name: string; first: (steps: Step[]) => Step | undefined };
const onStep = (name: string, test: (step: Step) => boolean): Signal => ({
  name,
  first: (steps) => steps.find(test),
});

const path = (step: Step): string => {
  try {
    const url = new URL(step.origin.url);
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return '';
  }
};
const host = (step: Step): string => {
  try {
    return new URL(step.origin.url).hostname;
  } catch {
    return '';
  }
};
const clickedText = (step: Step): string =>
  step.action.type === 'click' || step.action.type === 'double_click'
    ? `${step.dom?.text ?? ''} ${step.dom?.aria_label ?? ''}`.trim()
    : '';
const typed = (step: Step) => step.action.type === 'type' || step.action.type === 'key';

const FLIGHT_PAGE =
  /review|passenger|traveler|traveller|checkout|payment|purchase|confirm|itinerary|trip-?summary/i;
const FLIGHT_CLICK =
  /continue to (payment|checkout)|review (your )?(trip|itinerary)|book (now|this|flight)/i;
const SHOP_PAGE = /\/(cart|basket|bag|checkout)(\/|\?|#|$)/i;
const SHOP_TITLE = /\b(shopping cart|your cart|basket|checkout)\b/i;
const ADD_TO_CART = /add to (cart|basket|bag)/i;
const SAVE_CLICK = /^(save|send|share|done|submit)\b/i;
const SAVE_KEY = /^(ctrl|meta|cmd)\+s$/i;

// Office and Google editors save by themselves while the person types.
const EXCEL = (step: Step) =>
  /(^|\.)excel\.cloud\.microsoft$/.test(host(step)) ||
  /\/:x:\/|app=excel|\/x\/_layouts\//i.test(step.origin.url);
const POWERPOINT = (step: Step) =>
  /(^|\.)powerpoint\.cloud\.microsoft$/.test(host(step)) ||
  /\/:p:\/|app=powerpoint|\/p\/powerpointframe/i.test(step.origin.url);
const AUTOSAVE_EDITOR = (step: Step) =>
  EXCEL(step) ||
  POWERPOINT(step) ||
  /(^|\.)(word\.cloud\.microsoft|docs\.google\.com|officeapps\.live\.com)$/.test(host(step));

/** Typing this many times in an editor that saves by itself counts as saved work.
 *  Only for goals without done checks. */
const AUTOSAVE_EDITS = 3;

function editsIn(editor: (step: Step) => boolean, name: string): Signal {
  return {
    name,
    first: (steps) => steps.filter((step) => typed(step) && editor(step))[AUTOSAVE_EDITS - 1],
  };
}

const typedText = (step: Step): string =>
  step.action.type === 'type' ? (step.action.text ?? '') : '';
const keyCombo = (step: Step): string =>
  step.action.type === 'key' ? (step.action.key ?? '') : '';

/** Every done check met in the editor. Reached at the step that met the last one. */
function checksIn(editor: (step: Step) => boolean, checks: DoneCheck[], name: string): Signal {
  const meets = checks.map((check) => {
    const tests: Array<[RegExp, (step: Step) => string]> = [];
    if (check.typed) tests.push([new RegExp(check.typed, 'i'), typedText]);
    if (check.clicked) tests.push([new RegExp(check.clicked, 'i'), clickedText]);
    if (check.key) tests.push([new RegExp(check.key, 'i'), keyCombo]);
    return (step: Step) =>
      editor(step) &&
      tests.some(([pattern, read]) => {
        const value = read(step);
        return value !== '' && pattern.test(value);
      });
  });
  return {
    name,
    first: (steps) => {
      let last: Step | undefined;
      for (const meet of meets) {
        const step = steps.find(meet);
        if (!step) return undefined;
        if (!last || step.index > last.index) last = step;
      }
      return last;
    },
  };
}

function signalsFor(goal: SessionGoal): Signal[] {
  switch (goal.category) {
    case 'flight_booking':
      return [
        onStep(
          'flight_review_page',
          (step) =>
            siteForOrigin(step.origin).category === 'flight_booking' &&
            (FLIGHT_PAGE.test(path(step)) || FLIGHT_PAGE.test(step.origin.title)),
        ),
        onStep('flight_continue_click', (step) => FLIGHT_CLICK.test(clickedText(step))),
      ];
    case 'shopping':
      return [
        onStep('added_to_cart', (step) => ADD_TO_CART.test(clickedText(step))),
        onStep(
          'cart_or_checkout_page',
          (step) => SHOP_PAGE.test(path(step)) || SHOP_TITLE.test(step.origin.title),
        ),
      ];
    case 'productivity': {
      const checks = goalDoneChecks(goal.id);
      if (goal.app === 'excel')
        return [
          checks
            ? checksIn(EXCEL, checks, 'excel_task_checks')
            : editsIn(EXCEL, 'excel_edits_saved'),
        ];
      if (goal.app === 'powerpoint')
        return [
          checks
            ? checksIn(POWERPOINT, checks, 'powerpoint_task_checks')
            : editsIn(POWERPOINT, 'powerpoint_edits_saved'),
        ];
      return [
        onStep(
          'save_shortcut',
          (step) => step.action.type === 'key' && SAVE_KEY.test(step.action.key ?? ''),
        ),
        onStep('save_or_send_click', (step) => SAVE_CLICK.test(clickedText(step))),
        editsIn(AUTOSAVE_EDITOR, 'editor_edits_saved'),
      ];
    }
    default:
      return [];
  }
}

/** Null when there is no goal to check against. */
export function checkOutcome(
  goal: SessionGoal | null | undefined,
  steps: Step[],
): OutcomeCheck | null {
  if (!goal) return null;
  let earliest: { name: string; step: Step } | null = null;
  for (const signal of signalsFor(goal)) {
    const step = signal.first(steps);
    if (step && (!earliest || step.index < earliest.step.index))
      earliest = { name: signal.name, step };
  }
  return earliest
    ? { status: 'reached', signal: earliest.name, step_index: earliest.step.index }
    : { status: 'not_reached', signal: null, step_index: null };
}

/** completion.status on the upload: verified by the check, never assumed. */
export function completionStatus(
  outcome: OutcomeCheck | null,
): 'completed' | 'incomplete' | 'unverified' {
  if (!outcome) return 'unverified';
  return outcome.status === 'reached' ? 'completed' : 'incomplete';
}
