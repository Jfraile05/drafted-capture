import { Play } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { type GoalOption, goalsForWorkflow, workflowInDemand } from '../shared/goals';
import { sendMessage } from '../shared/hooks';
import {
  type AvailableWorkflow,
  type WorkflowAccess,
  annotationAvailable,
  selectedWorkflow,
  workflowRateLabel,
} from '../shared/workflows';

/** A listed goal by id, or the person's own words. */
export type GoalChoice = { id: string } | { text: string };

const APP_LABEL = { excel: 'Excel', powerpoint: 'PowerPoint' } as const;

export default function WorkflowPicker({
  uid,
  busy,
  onStart,
}: {
  uid: string;
  busy: boolean;
  onStart: (workflowId: string, annotationOptIn: boolean, goal?: GoalChoice) => void;
}) {
  const [workflows, setWorkflows] = useState<AvailableWorkflow[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [retry, setRetry] = useState(0);
  const [annotationOptIn, setAnnotationOptIn] = useState(false);
  const [goalId, setGoalId] = useState<string | null>(null);
  const [ownGoal, setOwnGoal] = useState<string | null>(null);
  const selectedDefinition = workflows.find((workflow) => workflow.id === selected);
  const goals = selected ? goalsForWorkflow(selected) : [];
  // Practice sessions stay on the device, so they need no goal.
  const needsGoal = !!selectedDefinition && !selectedDefinition.local_only;
  const goal: GoalChoice | undefined = goalId
    ? { id: goalId }
    : ownGoal?.trim()
      ? { text: ownGoal.trim() }
      : undefined;

  // biome-ignore lint/correctness/useExhaustiveDependencies: Retry requests a fresh server access check.
  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    // Just after sign in the background can lag a moment, so retry quietly first.
    const load = async (): Promise<WorkflowAccess> => {
      for (let attempt = 1; ; attempt++) {
        try {
          const access = await sendMessage<WorkflowAccess>('GET_WORKFLOWS');
          if (access?.uid === uid && Array.isArray(access.workflows)) return access;
          throw new Error('Workflow access unavailable');
        } catch (error) {
          if (cancelled || attempt >= 3) throw error;
          await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
        }
      }
    };
    void Promise.all([load(), selectedWorkflow(uid)])
      .then(([access, previous]) => {
        if (cancelled) return;
        setWorkflows(access.workflows);
        // Keep the last choice, otherwise pick the first so Start is one click.
        setSelected(
          access.workflows.some((item) => item.id === previous)
            ? previous
            : (access.workflows[0]?.id ?? null),
        );
        setStatus('ready');
      })
      .catch(() => {
        if (!cancelled) setStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, [uid, retry]);

  return (
    <div className="view-in mt-3 space-y-4">
      {status === 'loading' ? (
        <output className="block py-3 text-sm text-text-muted">Loading your workflows...</output>
      ) : status === 'error' ? (
        <div className="space-y-2 py-2">
          <p className="text-sm text-text-muted" role="alert">
            Couldn't load your workflows.
          </p>
          <button
            type="button"
            className="btn-ghost w-full"
            onClick={() => setRetry((value) => value + 1)}
          >
            Try again
          </button>
        </div>
      ) : workflows.length === 0 ? (
        <p className="py-3 text-sm leading-relaxed text-text-muted">
          No workflows assigned yet. Drafted will assign your first task here.
        </p>
      ) : (
        <fieldset className="stagger space-y-2" disabled={busy}>
          <legend className="sr-only">Choose a workflow</legend>
          {workflows.map((workflow) => (
            <label key={workflow.id} className="block cursor-pointer">
              <input
                type="radio"
                name="workflow"
                value={workflow.id}
                checked={selected === workflow.id}
                onChange={() => {
                  setSelected(workflow.id);
                  setAnnotationOptIn(false);
                  setGoalId(null);
                  setOwnGoal(null);
                }}
                className="peer sr-only"
              />
              <span className="option">
                <span className="option-radio" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-text">
                    {workflow.name}
                  </span>
                  {workflowInDemand(workflow.id) && (
                    <span className="mt-0.5 block text-[11px] text-text-muted">
                      <InDemandTag /> Excel and PowerPoint tasks
                    </span>
                  )}
                </span>
                <span className="shrink-0 text-right text-[13px] tabular-nums text-text-muted">
                  {workflowRateLabel(workflow.hourly_rate_cents)}
                  {annotationAvailable(workflow) && (
                    <span className="block text-[10px]">
                      +{workflowRateLabel(workflow.annotation_rate_cents)} annotation
                    </span>
                  )}
                </span>
              </span>
            </label>
          ))}
        </fieldset>
      )}
      {selectedDefinition && annotationAvailable(selectedDefinition) && (
        <label className="flex items-center gap-2 px-1 text-xs text-text-muted">
          <input
            type="checkbox"
            checked={annotationOptIn}
            disabled={busy}
            onChange={(event) => setAnnotationOptIn(event.target.checked)}
          />
          Annotation bonus (+{workflowRateLabel(selectedDefinition.annotation_rate_cents)})
        </label>
      )}
      {status === 'ready' && needsGoal && (
        <fieldset className="space-y-1.5" disabled={busy}>
          <legend className="px-1 pb-1 text-xs font-semibold text-text">
            Pick your goal before you start
          </legend>
          <div className="max-h-56 space-y-1.5 overflow-y-auto">
            {goals.map((option) => (
              <GoalRow
                key={option.id}
                option={option}
                checked={goalId === option.id}
                onChoose={() => {
                  setGoalId(option.id);
                  setOwnGoal(null);
                }}
              />
            ))}
            <label className="block cursor-pointer">
              <input
                type="radio"
                name="goal"
                checked={ownGoal !== null}
                onChange={() => {
                  setGoalId(null);
                  setOwnGoal('');
                }}
                className="peer sr-only"
              />
              <span className="option min-h-0 py-2 text-xs text-text">
                <span className="option-radio" aria-hidden="true" />
                My own goal
              </span>
            </label>
          </div>
          {ownGoal !== null && (
            <input
              type="text"
              value={ownGoal}
              onChange={(event) => setOwnGoal(event.target.value)}
              maxLength={300}
              placeholder="What will you get done?"
              aria-label="Your goal"
              className="field w-full text-xs"
            />
          )}
        </fieldset>
      )}
      <button
        type="button"
        onClick={() => selected && onStart(selected, annotationOptIn, needsGoal ? goal : undefined)}
        disabled={busy || status !== 'ready' || !selected || (needsGoal && !goal)}
        className="btn-primary btn-lg w-full"
      >
        <Play size={16} weight="fill" />
        {busy ? 'Starting...' : 'Start a task'}
      </button>
    </div>
  );
}

function GoalRow({
  option,
  checked,
  onChoose,
}: {
  option: GoalOption;
  checked: boolean;
  onChoose: () => void;
}) {
  return (
    <label className="block cursor-pointer">
      <input
        type="radio"
        name="goal"
        value={option.id}
        checked={checked}
        onChange={onChoose}
        className="peer sr-only"
      />
      <span className="option min-h-0 items-start py-2">
        <span className="option-radio mt-0.5" aria-hidden="true" />
        <span className="min-w-0 flex-1 text-xs leading-snug text-text">
          {(option.in_demand || option.app) && (
            <span className="mb-0.5 block text-[11px] text-text-muted">
              {option.in_demand && <InDemandTag />} {option.app && APP_LABEL[option.app]}
            </span>
          )}
          {option.text}
        </span>
      </span>
    </label>
  );
}

/** Says a kind of task is wanted right now. It does not change pay. */
function InDemandTag() {
  return (
    <span className="rounded-pill bg-green/15 px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-green">
      In demand
    </span>
  );
}
