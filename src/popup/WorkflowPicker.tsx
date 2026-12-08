import {
  ArrowDown,
  CaretDown,
  Check,
  MagnifyingGlass,
  PencilSimple,
  Play,
  PresentationChart,
  Table,
  X,
} from '@phosphor-icons/react';
import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import { type GoalOption, goalsForWorkflow, workflowInDemand } from '../shared/goals';
import { sendMessage } from '../shared/hooks';
import {
  type AvailableWorkflow,
  OFFICE_WORKFLOW_ID,
  type WorkflowAccess,
  annotationAvailable,
  markOfficeNewsSeen,
  officeNewsSeen,
  selectedWorkflow,
  workflowRateLabel,
} from '../shared/workflows';

/** A listed goal by id, or the person's own words. */
export type GoalChoice = { id: string } | { text: string };

const APP_LABEL = { excel: 'Excel', powerpoint: 'PowerPoint' } as const;
const APP_ICON = { excel: Table, powerpoint: PresentationChart } as const;

export default function WorkflowPicker({
  uid,
  busy,
  onSelect,
  onStart,
}: {
  uid: string;
  busy: boolean;
  /** The workflow picked right now, or null while none is ready. */
  onSelect: (workflowId: string | null) => void;
  onStart: (workflowId: string, annotationOptIn: boolean, goal?: GoalChoice) => void;
}) {
  const [workflows, setWorkflows] = useState<AvailableWorkflow[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [retry, setRetry] = useState(0);
  const [annotationOptIn, setAnnotationOptIn] = useState(false);
  const [choice, setChoice] = useState<GoalChoice | null>(null);
  const [newsSeen, setNewsSeen] = useState(true);
  const selectedDefinition = workflows.find((workflow) => workflow.id === selected);
  const goals = selected ? goalsForWorkflow(selected) : [];
  // Practice sessions stay on the device, so they need no goal.
  const needsGoal = !!selectedDefinition && !selectedDefinition.local_only;
  const goal: GoalChoice | undefined = !choice
    ? undefined
    : 'id' in choice
      ? choice
      : choice.text.trim()
        ? { text: choice.text.trim() }
        : undefined;
  const labelId = useId();
  // Point people at Office until they open the workflow list once.
  const showNews =
    status === 'ready' &&
    !newsSeen &&
    selected !== OFFICE_WORKFLOW_ID &&
    workflows.some((workflow) => workflow.id === OFFICE_WORKFLOW_ID);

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
    void Promise.all([load(), selectedWorkflow(uid), officeNewsSeen(uid)])
      .then(([access, previous, seen]) => {
        if (cancelled) return;
        setWorkflows(access.workflows);
        setNewsSeen(seen);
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

  useEffect(() => {
    onSelect(status === 'ready' ? selected : null);
    return () => onSelect(null);
  }, [onSelect, selected, status]);

  const chooseWorkflow = (id: string) => {
    if (id === selected) return;
    setSelected(id);
    setAnnotationOptIn(false);
    setChoice(null);
  };
  // Saved as soon as the list opens. The news stays up until it closes so nothing jumps.
  const onMenuOpenChange = (open: boolean) => {
    if (!showNews) return;
    if (open) void markOfficeNewsSeen(uid);
    else setNewsSeen(true);
  };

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
        <WorkflowSelect
          workflows={workflows}
          selected={selected}
          disabled={busy}
          news={showNews}
          onChoose={chooseWorkflow}
          onOpenChange={onMenuOpenChange}
        />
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
        <div>
          <span id={labelId} className="field-label px-1">
            Your task
          </span>
          {goals.length > 0 ? (
            <TaskPicker
              key={selected}
              labelId={labelId}
              goals={goals}
              choice={choice}
              disabled={busy}
              onChoose={setChoice}
            />
          ) : (
            <input
              type="text"
              value={choice && 'text' in choice ? choice.text : ''}
              onChange={(event) =>
                setChoice(event.target.value ? { text: event.target.value } : null)
              }
              maxLength={300}
              disabled={busy}
              placeholder="What will you get done?"
              aria-labelledby={labelId}
              className="field text-[13px]"
            />
          )}
        </div>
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

/** Move a highlighted row with the arrow keys, Home and End. Returns null for other keys. */
function moveActive(key: string, active: number, count: number): number | null {
  if (key === 'ArrowDown') return Math.min(active + 1, count - 1);
  if (key === 'ArrowUp') return Math.max(active - 1, 0);
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return null;
}

/** The workflow, as a dropdown. The menu opens in place under the button. */
function WorkflowSelect({
  workflows,
  selected,
  disabled,
  news,
  onChoose,
  onOpenChange,
}: {
  workflows: AvailableWorkflow[];
  selected: string | null;
  disabled: boolean;
  /** Announce Office above the button and highlight it in the menu. */
  news: boolean;
  onChoose: (id: string) => void;
  onOpenChange: (open: boolean) => void;
}) {
  const [open, setOpenState] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const current = workflows.find((workflow) => workflow.id === selected);
  const single = workflows.length < 2;
  const setOpen = (next: boolean) => {
    if (next !== open) onOpenChange(next);
    setOpenState(next);
  };

  useEffect(() => {
    if (open) listRef.current?.focus();
  }, [open]);

  const show = () => {
    const start = news ? OFFICE_WORKFLOW_ID : selected;
    setActive(
      Math.max(
        0,
        workflows.findIndex((workflow) => workflow.id === start),
      ),
    );
    setOpen(true);
  };
  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  };
  const pick = (index: number) => {
    const workflow = workflows[index];
    if (workflow) onChoose(workflow.id);
    close(true);
  };
  const onListKey = (event: KeyboardEvent) => {
    const next = moveActive(event.key, active, workflows.length);
    if (next !== null) setActive(next);
    else if (event.key === 'Enter' || event.key === ' ') pick(active);
    else if (event.key === 'Escape') close(true);
    else {
      if (event.key === 'Tab') close(false);
      return;
    }
    event.preventDefault();
  };

  return (
    <div
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      {news && (
        <button
          type="button"
          className="news-strip view-in"
          disabled={disabled}
          onClick={() => (open ? close(false) : show())}
        >
          <span className="news-pill">New</span>
          <span className="min-w-0 flex-1 truncate">Office tasks: Excel and PowerPoint</span>
          <ArrowDown size={13} weight="bold" className="shrink-0 text-green-ink" />
        </button>
      )}
      <button
        ref={triggerRef}
        type="button"
        className={`select-trigger ${news && !open ? 'is-news' : ''}`}
        aria-label={`Workflow: ${current?.name ?? 'none'}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        disabled={disabled || single}
        onClick={() => (open ? close(false) : show())}
        onKeyDown={(event) => {
          if (!open && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
            event.preventDefault();
            show();
          }
        }}
      >
        <span className="flex min-w-0 flex-1 items-center gap-2">
          <span className="truncate text-sm font-semibold text-text">{current?.name}</span>
          {current && workflowInDemand(current.id) && <InDemandTag />}
        </span>
        {current && (
          <span className="shrink-0 text-[13px] tabular-nums text-text-muted">
            {workflowRateLabel(current.hourly_rate_cents)}
          </span>
        )}
        {!single && (
          <CaretDown
            size={14}
            weight="bold"
            className={`select-caret shrink-0 text-text-muted ${open ? 'rotate-180' : ''}`}
          />
        )}
      </button>
      {open && (
        <div
          ref={listRef}
          id={listId}
          // biome-ignore lint/a11y/useSemanticElements: A native select has no search and cannot show rates or tags.
          role="listbox"
          tabIndex={-1}
          aria-label="Workflows"
          aria-activedescendant={`${listId}-${active}`}
          className="menu view-in"
          onKeyDown={onListKey}
        >
          {workflows.map((workflow, index) => (
            // biome-ignore lint/a11y/useKeyWithClickEvents: The listbox handles the keyboard.
            <div
              key={workflow.id}
              id={`${listId}-${index}`}
              // biome-ignore lint/a11y/useSemanticElements: Rows hold icons, rates and tags, which native options cannot.
              role="option"
              tabIndex={-1}
              aria-selected={workflow.id === selected}
              className={`menu-item ${index === active ? 'is-active' : ''}`}
              onMouseEnter={() => setActive(index)}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => pick(index)}
            >
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span className="truncate font-medium">{workflow.name}</span>
                  {workflowInDemand(workflow.id) && <InDemandTag />}
                  {news && workflow.id === OFFICE_WORKFLOW_ID && (
                    <span className="news-pill">New</span>
                  )}
                </span>
                {workflow.id === OFFICE_WORKFLOW_ID && (
                  <span className="block text-[11px] text-text-muted">
                    Excel and PowerPoint tasks
                  </span>
                )}
                {annotationAvailable(workflow) && (
                  <span className="block text-[11px] text-text-muted">
                    +{workflowRateLabel(workflow.annotation_rate_cents)} annotation
                  </span>
                )}
              </span>
              <span className="shrink-0 tabular-nums text-text-muted">
                {workflowRateLabel(workflow.hourly_rate_cents)}
              </span>
              <Check
                size={14}
                weight="bold"
                className={`shrink-0 text-green-ink ${workflow.id === selected ? '' : 'invisible'}`}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Search the listed tasks, or use your own words when the task is not there. */
function TaskPicker({
  labelId,
  goals,
  choice,
  disabled,
  onChoose,
}: {
  labelId: string;
  goals: GoalOption[];
  choice: GoalChoice | null;
  disabled: boolean;
  onChoose: (choice: GoalChoice | null) => void;
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const changeRef = useRef<HTMLButtonElement>(null);
  // Where focus goes after the next render: the search field or the Change button.
  const focusNext = useRef<'input' | 'change' | null>(null);
  const own = query.trim();
  const words = own.toLowerCase();
  const matches = words
    ? goals.filter((item) =>
        [item.title, item.text, item.app && APP_LABEL[item.app]]
          .join(' ')
          .toLowerCase()
          .includes(words),
      )
    : goals;
  const count = matches.length + (own ? 1 : 0);
  const listed = choice && 'id' in choice ? goals.find((item) => item.id === choice.id) : null;

  useEffect(() => {
    if (focusNext.current === 'input') inputRef.current?.focus();
    if (focusNext.current === 'change') changeRef.current?.focus();
    focusNext.current = null;
  });

  const pick = (index: number) => {
    const item = matches[index];
    if (item) onChoose({ id: item.id });
    else if (own) onChoose({ text: own });
    else return;
    setQuery('');
    setOpen(false);
    focusNext.current = 'change';
  };
  const change = () => {
    setQuery(choice && 'text' in choice ? choice.text : '');
    onChoose(null);
    setActive(0);
    focusNext.current = 'input';
  };
  const onKey = (event: KeyboardEvent) => {
    const next = count ? moveActive(event.key, active, count) : null;
    if (next !== null) {
      setActive(next);
      setOpen(true);
      // The list shows only a few rows, so keep the highlighted one in view.
      document.getElementById(`${listId}-${next}`)?.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Enter' && open) pick(active);
    else if (event.key === 'Escape' && open) setOpen(false);
    else return;
    event.preventDefault();
  };

  if (choice) {
    const Icon = listed?.app ? APP_ICON[listed.app] : PencilSimple;
    return (
      <div className="task-picked view-in">
        <div className="flex items-start gap-2.5">
          <Icon size={15} weight="bold" className="mt-0.5 shrink-0 text-green-ink" />
          <span className="min-w-0 flex-1 text-[13px] font-semibold leading-snug text-text">
            {listed ? (listed.title ?? listed.text) : 'text' in choice && choice.text}
          </span>
          {listed?.app && (
            <span className="mt-px shrink-0 text-[11px] text-text-muted">
              {APP_LABEL[listed.app]}
            </span>
          )}
          <button
            ref={changeRef}
            type="button"
            className="icon-btn -my-1 -mr-1.5 h-7 w-7 shrink-0"
            aria-label="Change task"
            disabled={disabled}
            onClick={change}
          >
            <X size={14} weight="bold" />
          </button>
        </div>
        {listed?.title && (
          <p className="mt-1.5 pl-[25px] text-xs leading-relaxed text-text-muted">{listed.text}</p>
        )}
      </div>
    );
  }

  return (
    <div
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <div className="relative">
        <MagnifyingGlass
          size={15}
          weight="bold"
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-faint"
        />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-labelledby={labelId}
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && count ? `${listId}-${active}` : undefined}
          value={query}
          maxLength={300}
          disabled={disabled}
          placeholder="Search tasks or write your own"
          className="field pl-9 text-[13px]"
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
            setOpen(true);
          }}
          onKeyDown={onKey}
        />
      </div>
      {open && count > 0 && (
        // Rows are not focusable, so a press must not pull focus out of the field.
        <div
          id={listId}
          // biome-ignore lint/a11y/useSemanticElements: A native select has no search and cannot show rates or tags.
          role="listbox"
          tabIndex={-1}
          aria-labelledby={labelId}
          // Two rows, so Start and the footer stay inside the 600px popup even with the Office news up.
          className="menu view-in max-h-[92px] overflow-y-auto"
          onMouseDown={(event) => event.preventDefault()}
        >
          {matches.map((item, index) => {
            const Icon = item.app ? APP_ICON[item.app] : null;
            return (
              // biome-ignore lint/a11y/useKeyWithClickEvents: The search field handles the keyboard.
              <div
                key={item.id}
                id={`${listId}-${index}`}
                // biome-ignore lint/a11y/useSemanticElements: Rows hold icons, rates and tags, which native options cannot.
                role="option"
                tabIndex={-1}
                aria-selected={index === active}
                className={`menu-item ${index === active ? 'is-active' : ''}`}
                onMouseEnter={() => setActive(index)}
                onClick={() => pick(index)}
              >
                {Icon && <Icon size={15} weight="bold" className="shrink-0 text-green-ink" />}
                <span className="min-w-0 flex-1 truncate">{item.title ?? item.text}</span>
                {item.app && (
                  <span className="shrink-0 text-[11px] text-text-faint">
                    {APP_LABEL[item.app]}
                  </span>
                )}
              </div>
            );
          })}
          {own && (
            // biome-ignore lint/a11y/useKeyWithClickEvents: The search field handles the keyboard.
            <div
              id={`${listId}-${matches.length}`}
              // biome-ignore lint/a11y/useSemanticElements: Rows hold icons, rates and tags, which native options cannot.
              role="option"
              tabIndex={-1}
              aria-selected={active === matches.length}
              className={`menu-item ${active === matches.length ? 'is-active' : ''} ${matches.length ? 'menu-own' : ''}`}
              onMouseEnter={() => setActive(matches.length)}
              onClick={() => pick(matches.length)}
            >
              <PencilSimple size={15} weight="bold" className="shrink-0 text-text-muted" />
              <span className="min-w-0 flex-1 truncate">
                Use <span className="font-semibold">“{own}”</span>
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Says a kind of task is wanted right now. It does not change pay. */
function InDemandTag() {
  return (
    <span className="shrink-0 rounded-pill bg-green/15 px-1.5 py-px text-[10.5px] font-semibold text-green-ink">
      In demand
    </span>
  );
}
