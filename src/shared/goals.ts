// Goals a contributor picks before recording. The list in config/goals.json is
// a placeholder until the real goal bank lands.
import bank from '../config/goals.json';

export type GoalCategory = 'flight_booking' | 'shopping' | 'productivity';
export type GoalApp = 'excel' | 'powerpoint';

/** The goal a session was recorded for. id is null for a goal the person typed. */
export interface SessionGoal {
  id: string | null;
  text: string;
  category: GoalCategory | null;
  app: GoalApp | null;
}

export interface GoalOption {
  id: string;
  text: string;
  app?: GoalApp;
  /** Short name the Office board shows. The full text shows once the goal is picked. */
  title?: string;
  /** Shows the In demand tag. Pay is unchanged. */
  in_demand?: boolean;
  /** What a finished session shows. The outcome is reached once every check is met. */
  done_when?: DoneCheck[];
}

/** One sign of a finished task. A step meets it when it matches any pattern given
 *  (regex, case ignored): text typed, the label of a clicked control, or a key combo. */
export interface DoneCheck {
  typed?: string;
  clicked?: string;
  key?: string;
}

const WORKFLOW_CATEGORY: Record<string, GoalCategory> = {
  'flight-booking': 'flight_booking',
  'online-shopping': 'shopping',
  productivity: 'productivity',
  // Office goals keep the productivity category so they line up with the
  // platform lab's Excel and PowerPoint tasks. app tells them apart.
  office: 'productivity',
};

export function goalCategory(workflowId: string): GoalCategory | null {
  return WORKFLOW_CATEGORY[workflowId] ?? null;
}

/** Goals for a workflow, in-demand ones first. */
export function goalsForWorkflow(workflowId: string): GoalOption[] {
  const list = (bank as Record<string, unknown>)[workflowId];
  if (!Array.isArray(list)) return [];
  return [...(list as GoalOption[])].sort(
    (a, b) => Number(b.in_demand === true) - Number(a.in_demand === true),
  );
}

/** The done checks of a listed goal, or null when it has none. */
export function goalDoneChecks(id: string | null): DoneCheck[] | null {
  if (!id) return null;
  for (const list of Object.values(bank as Record<string, unknown>)) {
    if (!Array.isArray(list)) continue;
    const goal = (list as GoalOption[]).find((item) => item.id === id);
    if (goal) return goal.done_when?.length ? goal.done_when : null;
  }
  return null;
}

/** True when any goal for this workflow is in demand. */
export function workflowInDemand(workflowId: string): boolean {
  return goalsForWorkflow(workflowId).some((goal) => goal.in_demand === true);
}

/** The goal to store on a session: a listed one by id, or the person's own words. */
export function sessionGoal(
  workflowId: string,
  choice: { id: string } | { text: string },
): SessionGoal | null {
  const category = goalCategory(workflowId);
  if ('id' in choice) {
    const goal = goalsForWorkflow(workflowId).find((item) => item.id === choice.id);
    return goal ? { id: goal.id, text: goal.text, category, app: goal.app ?? null } : null;
  }
  const text = choice.text.trim();
  return text ? { id: null, text, category, app: null } : null;
}
