import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { EXPORT_GATE, activitySummary, exportGate, idleTime } from '../src/shared/activity';
import {
  type SessionGoal,
  goalsForWorkflow,
  sessionGoal,
  workflowInDemand,
} from '../src/shared/goals';
import { checkOutcome, completionStatus } from '../src/shared/outcomes';
import type { Action, Step } from '../src/shared/types';
import { computeComputerUseQuality } from '../src/vendor/seeker/lib/tasks/qualityScoring';

let clock = 0;
function step(index: number, url: string, action: Action, extra: Partial<Step> = {}): Step {
  clock += 1000;
  return {
    index,
    timestamp: clock,
    duration_to_next: null,
    action,
    screenshot: null,
    dom: null,
    origin: { tab_id: 1, frame_id: 0, url, title: '' },
    annotation: null,
    ...extra,
  };
}
const click = (text: string) => ({
  dom: {
    selector: 'button',
    xpath: '',
    tag: 'button',
    text,
    aria_role: 'button',
    aria_label: null,
    rect: { x: 0, y: 0, width: 10, height: 10 },
    visible: true,
    interactive: true,
    input_type: null,
    input_value: null,
  },
});
const goal = (category: SessionGoal['category'], app: SessionGoal['app'] = null): SessionGoal => ({
  id: 'g',
  text: 'goal',
  category,
  app,
});

describe('goal bank', () => {
  it('gives Excel and PowerPoint goals their own in-demand Office workflow', () => {
    const office = goalsForWorkflow('office');
    assert.equal(office.filter((g) => g.app === 'excel').length, 6);
    assert.equal(office.filter((g) => g.app === 'powerpoint').length, 4);
    assert.ok(office.every((g) => g.in_demand && g.title));
    assert.ok(goalsForWorkflow('productivity').every((g) => !g.app));
    assert.equal(workflowInDemand('office'), true);
    assert.equal(workflowInDemand('productivity'), false);
    assert.equal(workflowInDemand('flight-booking'), false);
    assert.deepEqual(goalsForWorkflow('unknown-workflow'), []);
  });

  it("stores a listed goal with its category and app, or the person's own words", () => {
    // Office goals keep the productivity category, like the platform lab tasks.
    assert.deepEqual(sessionGoal('office', { id: 'xl-001' }), {
      id: 'xl-001',
      text: goalsForWorkflow('office').find((g) => g.id === 'xl-001')?.text,
      category: 'productivity',
      app: 'excel',
    });
    assert.deepEqual(sessionGoal('flight-booking', { text: '  Book LAX to JFK  ' }), {
      id: null,
      text: 'Book LAX to JFK',
      category: 'flight_booking',
      app: null,
    });
    assert.equal(sessionGoal('productivity', { id: 'not-a-goal' }), null);
    assert.equal(sessionGoal('productivity', { text: '   ' }), null);
  });

  it('gives every Office goal done checks that compile', () => {
    for (const option of goalsForWorkflow('office')) {
      assert.ok(option.done_when?.length, `${option.id} has no done checks`);
      for (const check of option.done_when ?? []) {
        const patterns = [check.typed, check.clicked, check.key].filter(Boolean) as string[];
        assert.ok(patterns.length > 0, `${option.id} has an empty check`);
        for (const pattern of patterns) assert.doesNotThrow(() => new RegExp(pattern, 'i'));
      }
    }
  });
});

describe('outcome checks', () => {
  it('needs a goal', () => {
    assert.equal(checkOutcome(null, []), null);
    assert.equal(completionStatus(null), 'unverified');
  });

  it('flight booking: reaching the review page counts, search results do not', () => {
    const search = step(0, 'https://www.delta.com/flight-search/search-results?from=JFK', {
      type: 'navigate',
    });
    assert.equal(checkOutcome(goal('flight_booking'), [search])?.status, 'not_reached');
    const review = step(1, 'https://www.delta.com/checkout/review-trip', { type: 'navigate' });
    assert.deepEqual(checkOutcome(goal('flight_booking'), [search, review]), {
      status: 'reached',
      signal: 'flight_review_page',
      step_index: 1,
    });
    // A review path on a site that is not an airline is not a flight outcome.
    const other = step(2, 'https://example.com/review', { type: 'navigate' });
    assert.equal(checkOutcome(goal('flight_booking'), [other])?.status, 'not_reached');
  });

  it('shopping: add to cart or the cart page counts, a product page does not', () => {
    const product = step(0, 'https://www.amazon.com/dp/B000', { type: 'navigate' });
    assert.equal(checkOutcome(goal('shopping'), [product])?.status, 'not_reached');
    const add = step(1, 'https://www.amazon.com/dp/B000', { type: 'click' }, click('Add to Cart'));
    assert.equal(checkOutcome(goal('shopping'), [product, add])?.signal, 'added_to_cart');
    const cart = step(2, 'https://www.target.com/cart', { type: 'navigate' });
    assert.equal(checkOutcome(goal('shopping'), [product, cart])?.signal, 'cart_or_checkout_page');
    // "cartoons" is not a cart.
    const lookalike = step(3, 'https://example.com/cartoons', { type: 'navigate' });
    assert.equal(checkOutcome(goal('shopping'), [lookalike])?.status, 'not_reached');
  });

  it('productivity: a save shortcut or button counts', () => {
    const save = step(0, 'https://www.notion.so/page', { type: 'key', key: 'meta+s' });
    assert.equal(checkOutcome(goal('productivity'), [save])?.signal, 'save_shortcut');
    const send = step(1, 'https://example.com/compose', { type: 'click' }, click('Send'));
    assert.equal(checkOutcome(goal('productivity'), [send])?.signal, 'save_or_send_click');
  });

  it('xl-001 is done after the SUM formula and the currency format, not after three edits', () => {
    const budget = sessionGoal('office', { id: 'xl-001' });
    const book =
      'https://contoso.sharepoint.com/:x:/r/personal/me/_layouts/15/Doc.aspx?file=Book.xlsx';
    const edits = [
      step(0, book, { type: 'type', text: 'Expense' }),
      step(1, book, { type: 'key', key: 'Enter' }),
      step(2, book, { type: 'type', text: 'Rent' }),
    ];
    assert.equal(checkOutcome(budget, edits)?.status, 'not_reached');
    const sum = step(3, book, { type: 'type', text: '=SUM(B2:B6)' });
    assert.equal(checkOutcome(budget, [...edits, sum])?.status, 'not_reached');
    const currency = step(4, book, { type: 'click' }, click('Currency'));
    assert.deepEqual(checkOutcome(budget, [...edits, sum, currency]), {
      status: 'reached',
      signal: 'excel_task_checks',
      step_index: 4,
    });
    // The currency shortcut works as well as the menu.
    const shortcut = step(5, book, { type: 'key', key: 'ctrl+shift+$' });
    assert.equal(checkOutcome(budget, [sum, shortcut])?.step_index, 5);
  });

  it('done checks only count in the goal app', () => {
    const budget = sessionGoal('office', { id: 'xl-001' });
    const sheets = 'https://docs.google.com/spreadsheets/d/1';
    const elsewhere = [
      step(0, sheets, { type: 'type', text: '=SUM(B2:B6)' }),
      step(1, sheets, { type: 'click' }, click('Currency')),
    ];
    assert.equal(checkOutcome(budget, elsewhere)?.status, 'not_reached');
  });

  it('PowerPoint goals use their own done checks', () => {
    const revenue = sessionGoal('office', { id: 'pp-002' });
    const deck = 'https://contoso.sharepoint.com/:p:/r/personal/me/deck.pptx';
    const chart = step(0, deck, { type: 'click' }, click('Chart'));
    const column = step(1, deck, { type: 'click' }, click('Clustered Column'));
    assert.equal(checkOutcome(revenue, [chart, column])?.status, 'not_reached');
    const labels = step(2, deck, { type: 'click' }, click('Data Labels'));
    assert.deepEqual(checkOutcome(revenue, [chart, column, labels]), {
      status: 'reached',
      signal: 'powerpoint_task_checks',
      step_index: 2,
    });
  });

  it('Excel goals without done checks still need three edits in Excel for the web', () => {
    const excel = 'https://excel.cloud.microsoft/open/onedrive/?docId=1';
    const edits = [0, 1, 2].map((i) => step(i, excel, { type: 'type', text: 'x' }));
    assert.equal(
      checkOutcome(goal('productivity', 'excel'), edits.slice(0, 2))?.status,
      'not_reached',
    );
    assert.deepEqual(checkOutcome(goal('productivity', 'excel'), edits), {
      status: 'reached',
      signal: 'excel_edits_saved',
      step_index: 2,
    });
    const sheets = [0, 1, 2].map((i) =>
      step(i, 'https://docs.google.com/spreadsheets/d/1', { type: 'type', text: 'x' }),
    );
    assert.equal(checkOutcome(goal('productivity', 'excel'), sheets)?.status, 'not_reached');
    const deck = [0, 1, 2].map((i) =>
      step(i, 'https://contoso.sharepoint.com/:p:/r/deck.pptx', { type: 'key', key: 'Enter' }),
    );
    assert.equal(
      checkOutcome(goal('productivity', 'powerpoint'), deck)?.signal,
      'powerpoint_edits_saved',
    );
  });

  it('picks the earliest signal', () => {
    const cart = step(5, 'https://www.amazon.com/cart', { type: 'navigate' });
    const add = step(
      3,
      'https://www.amazon.com/dp/B000',
      { type: 'click' },
      click('Add to basket'),
    );
    assert.equal(checkOutcome(goal('shopping'), [add, cart])?.step_index, 3);
    assert.equal(completionStatus({ status: 'reached', signal: 'x', step_index: 3 }), 'completed');
    assert.equal(
      completionStatus({ status: 'not_reached', signal: null, step_index: null }),
      'incomplete',
    );
  });
});

describe('activity and the export gate', () => {
  const at = (timestamp: number, type: Action['type']) => ({
    timestamp,
    action: { type } as Action,
  });

  it('counts long stretches of timer screenshots between actions as idle', () => {
    const steps = [at(0, 'click')];
    for (let t = 2000; t <= 180_000; t += 2000) steps.push(at(t, 'screenshot'));
    steps.push(at(182_000, 'click'), at(184_000, 'type'));
    const { recordedMs, idleMs } = idleTime(steps);
    assert.equal(recordedMs, 184_000);
    assert.equal(idleMs, 182_000);
    assert.equal(activitySummary(steps, 184_000).idle_share, 0.99);
  });

  it('leaves out a pause, a gap with no step at all', () => {
    const before = Array.from({ length: 10 }, (_, i) => at(i * 1000, i % 2 ? 'type' : 'click'));
    const after = before.map((s) => ({ ...s, timestamp: s.timestamp + 500_000 }));
    assert.deepEqual(idleTime([...before, ...after]), { recordedMs: 18_000, idleMs: 0 });
  });

  it('a steady session is not idle and passes the gate', () => {
    const steps = Array.from({ length: 60 }, (_, i) => at(i * 3000, i % 2 ? 'click' : 'scroll'));
    const activeMs = 180_000;
    const activity = activitySummary(steps, activeMs);
    assert.equal(activity.idle_share, 0);
    assert.equal(activity.real_action_count, 60);
    assert.equal(activity.real_actions_per_active_min, 20);
    assert.equal(activity.active_non_idle_ms, activeMs);
    const reached = { status: 'reached' as const, signal: 'added_to_cart', step_index: 4 };
    assert.deepEqual(exportGate(goal('shopping'), reached, activity, activeMs), {
      passed: true,
      reasons: [],
    });
  });

  it('names every reason a session fails', () => {
    const activity = {
      idle_share: 0.5,
      real_action_count: 3,
      real_actions_per_active_min: 1,
      active_non_idle_ms: 0,
    };
    assert.deepEqual(exportGate(null, null, activity, 30_000).reasons, [
      'no_goal',
      'idle_share_too_high',
      'too_few_actions',
      'too_short',
    ]);
    const missed = { status: 'not_reached' as const, signal: null, step_index: null };
    assert.deepEqual(
      exportGate(
        goal('shopping'),
        missed,
        { ...activity, idle_share: 0.1, real_action_count: 50 },
        EXPORT_GATE.minActiveMs,
      ).reasons,
      ['outcome_not_reached'],
    );
  });
});

describe('upload quality score', () => {
  const score = (status: string) =>
    computeComputerUseQuality({ completion: { status }, trajectory: {} }, {});
  it('gives a reached goal full marks, no goal the middle, a missed goal the least', () => {
    assert.equal(score('completed') - score('incomplete'), 27);
    assert.equal(score('unverified') - score('incomplete'), 12);
    assert.equal(score('unverified'), score('impossible'));
  });
});
