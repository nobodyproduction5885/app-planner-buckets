import { useEffect, useId, useMemo, useState, type FormEvent } from 'react';
import type { PlannerTaskV2 } from '../types/v2';
import type { WorkspaceRoute } from '../types/workspace';
import { useWorkspaceView } from './WorkspaceContext';
import { descendantPlannerIds, parentRoute, routeName, routeTrail, taskOrigin, tasksForRoute, searchTasksForRoute, rankOpenTasksForFocus, workspaceChildren, type WorkspaceTaskSearchStatus } from '../services/workspaceSelectors';
import { defaultProjectColor, readProjectColor } from '../services/projectAppearance';
import { TaskWorkspaceLinks } from './TaskWorkspaceLinks';
import { sameTaskEditVersion, taskEditVersion, type WorkspaceTaskEditVersion } from '../services/workspaceTaskEditing';
import { WorkspaceCreateControls, WorkspaceScopeSettings, WorkspaceAssignExisting } from './WorkspaceForms';

const LEVEL_LABELS: Record<string, string> = { all: 'All', area: 'Area', project: 'Project', planner: 'Planner', task: 'Task' };
export const levelLabel = (kind: string): string => LEVEL_LABELS[kind] ?? kind;

export function WorkspaceToolbar() {
  const view = useWorkspaceView();
  if (!view?.history) return <nav className="workspace-bar" aria-label="Workspace hierarchy"><strong>Local workspace</strong><span>Loading planner…</span></nav>;
  const data = view.history.data;
  const route = view.route;
  const plannerId = route.kind === 'planner' ? route.id : null;
  const incoming = plannerId ? tasksForRoute(data, route).filter((task) => task.projectId !== plannerId).length : 0;
  return <nav className="workspace-bar" aria-label="Workspace hierarchy">
    <button type="button" className="secondary-button" disabled={route.kind === 'all'} onClick={() => view.navigate(parentRoute(data, route))}>↑ Up one level</button>
    <ol className="workspace-breadcrumbs">{routeTrail(data, route).map((part, index, trail) => <li key={part.kind === 'all' ? 'all' : `${part.kind}:${part.id}`}>
      {index === trail.length - 1 ? <span aria-current="page"><small>{levelLabel(part.kind)}</small>{routeName(data, part)}</span>
        : <button type="button" className="text-button" onClick={() => view.navigate(part)}>{routeName(data, part)}</button>}
    </li>)}</ol>
    <div className="workspace-bar-actions">
      <button type="button" className="secondary-button" onClick={view.expand}>Expand grid</button>
      {incoming > 0 ? <button type="button" className="secondary-button" onClick={view.expand}>Shared tasks ({incoming})</button> : null}
      {route.kind !== 'planner' && view.activePlannerId ? <button type="button" className="secondary-button" onClick={() => view.openPlanner(view.activePlannerId)}>Back to planner</button> : null}
      <button type="button" className="text-button" disabled={view.blocked || !view.history.canUndo} onClick={view.undo}>Undo workspace change</button>
      <button type="button" className="text-button" disabled={view.blocked || !view.history.canRedo} onClick={view.redo}>Redo workspace change</button>
    </div>
  </nav>;
}

/** Inbox assignment and next-action bucket progression share one canonical
 * compare-and-apply operation. Only the owning planner supplies destinations.
 */
function TaskBucketAssignment({ task, mode }: { task: PlannerTaskV2; mode: 'inbox' | 'focus' }) {
  const view = useWorkspaceView();
  const [selection, setSelection] = useState<{
    bucketId: string; expected: WorkspaceTaskEditVersion;
  } | null>(null);
  const data = view?.history?.data;
  useEffect(() => setSelection(null), [task.projectId, task.bucketId]);
  const isEligible = task.archivedAt === null && !task.completed
    && (mode !== 'inbox' || task.bucketId === null);
  if (!view || !data || !isEligible) return null;
  const ownerBuckets = data.buckets.filter((bucket) => bucket.projectId === task.projectId
    && (mode === 'inbox' || bucket.id !== task.bucketId));
  const hasDestination = ownerBuckets.some((bucket) => bucket.id === selection?.bucketId);
  const hasStaleSelection = Boolean(selection && !sameTaskEditVersion(task, selection.expected));
  const isInbox = mode === 'inbox';
  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (view.blocked || !hasDestination || hasStaleSelection || !selection) return;
    view.dispatch({ type: 'WORKSPACE_EDIT_TASK', taskId: task.id, expected: selection.expected,
      draft: { title: task.title, description: task.description, bucketId: selection.bucketId },
      updatedAt: new Date().toISOString() });
  };
  return <form className="workspace-inbox-assignment"
    aria-label={isInbox ? `Assign ${task.title} to a bucket` : `Move ${task.title} to another bucket`}
    onSubmit={handleSubmit}>
    <label>{isInbox ? 'Bucket in owning planner' : 'Move to bucket in owning planner'}
      <select value={hasDestination ? selection?.bucketId ?? '' : ''}
        onChange={(event) => setSelection(event.target.value
          ? { bucketId: event.target.value, expected: taskEditVersion(task) } : null)}
        disabled={view.blocked || ownerBuckets.length === 0} required>
        <option value="">Choose bucket</option>
        {ownerBuckets.map((bucket) => <option key={bucket.id} value={bucket.id}>{bucket.name}</option>)}
      </select>
    </label>
    <button type="submit" className="secondary-button" disabled={view.blocked || !hasDestination || hasStaleSelection}>
      {isInbox ? 'Assign bucket' : 'Move bucket'}
    </button>
    {hasStaleSelection ? <p className="workspace-helper" role="alert">
      This task changed after choosing a bucket. Select the destination again to review the current task.
    </p> : null}
    {!ownerBuckets.length ? <p className="workspace-helper">
      {isInbox ? 'No buckets in this task\'s owning planner.' : 'No other buckets in this task\'s owning planner.'}
      <button type="button" className="text-button" onClick={() => view.openPlanner(task.projectId)}>Open owning planner</button>
    </p> : null}
  </form>;
}

export function TaskRollupRow({ task, compact = false, inboxTriage = false, isFocusProgress = false }: {
  task: PlannerTaskV2; compact?: boolean; inboxTriage?: boolean; isFocusProgress?: boolean;
}) {
  const view = useWorkspaceView();
  if (!view?.history) return null;
  return <article className="workspace-task-row" data-completed={task.completed}>
    <div className="workspace-task-row-head">
      <input type="checkbox" checked={task.completed} disabled={view.blocked}
        aria-label={compact ? (task.completed ? 'Reopen task ' : 'Complete task ') + task.title : 'Complete shared task ' + task.title}
        onChange={() => view.dispatch({ type: 'TOGGLE_TASK', projectId: task.projectId, taskId: task.id, updatedAt: new Date().toISOString() })} />
      <button type="button" className="workspace-task-title" onClick={() => view.openTask(task.id)}>{task.title}</button>
    </div>
    {task.description && !compact ? <p>{task.description}</p> : null}
    <small className="workspace-origin">{taskOrigin(view.history.data, task)}{compact ? (task.completed ? ' · Completed' : ' · Open') : ''}</small>
    {inboxTriage ? <TaskBucketAssignment task={task} mode="inbox" /> : null}
    {isFocusProgress ? <TaskBucketAssignment task={task} mode="focus" /> : null}
    {!compact ? <TaskWorkspaceLinks taskId={task.id} /> : null}
  </article>;
}

function TaskGroup({ name, tasks }: { name: string; tasks: PlannerTaskV2[] }) {
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? tasks : tasks.slice(0, 8);
  return <section className="workspace-bucket-group" aria-label={name}>
    <h4>{name}<span>{tasks.length} open</span></h4>
    {shown.map((task) => <TaskRollupRow key={task.id} task={task} />)}
    {tasks.length > 8 ? <button type="button" className="text-button" aria-expanded={expanded} onClick={() => setExpanded((current) => !current)}>
      {expanded ? 'Show fewer tasks' : `Show ${tasks.length - shown.length} more tasks`}
    </button> : null}
  </section>;
}
export function TaskBucketGroups({ tasks }: { tasks: PlannerTaskV2[] }) {
  const view = useWorkspaceView();
  const groups = useMemo(() => {
    const result = new Map<string, PlannerTaskV2[]>();
    for (const task of tasks) {
      const key = JSON.stringify([task.projectId, task.bucketId]);
      const existing = result.get(key);
      if (existing) existing.push(task); else result.set(key, [task]);
    }
    return [...result.entries()];
  }, [tasks]);
  if (!view?.history) return null;
  if (!tasks.length) return <p className="workspace-empty">No open tasks.</p>;
  return <>{groups.map(([key, grouped]) => <TaskGroup key={key} name={taskOrigin(view.history!.data, grouped[0])} tasks={grouped} />)}</>;
}
const FIND_PAGE_SIZE = 12;

/** Read-only scoped discovery into the existing canonical editor and reducer. */
export function WorkspaceTaskFinder({ openCount, unassignedCount }: { openCount: number; unassignedCount: number }) {
  const view = useWorkspaceView();
  const searchId = useId();
  const statusId = useId();
  const resultsId = useId();
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<WorkspaceTaskSearchStatus>('open');
  const [unassignedOnly, setUnassignedOnly] = useState(false);
  const [isFocusMode, setIsFocusMode] = useState(false);
  const [limit, setLimit] = useState(FIND_PAGE_SIZE);
  const [selectedEntries, setSelectedEntries] = useState<Array<{
    taskId: string; expected: WorkspaceTaskEditVersion;
  }>>([]);
  const [batchBucketId, setBatchBucketId] = useState('');
  const data = view?.history?.data;
  const route = view?.route ?? { kind: 'all' as const };
  const scopeId = 'id' in route ? route.id : '';
  const matches = useMemo(() => {
    if (!expanded || !data) return [];
    const tasks = searchTasksForRoute(data, route, query, status, unassignedOnly);
    return isFocusMode && status === 'open' ? rankOpenTasksForFocus(tasks) : tasks;
  }, [expanded, data, route.kind, scopeId, query, status, unassignedOnly, isFocusMode]);
  const inboxMode = unassignedOnly && status === 'open';
  const selectedIds = selectedEntries.map((entry) => entry.taskId);
  const selectedIdSet = new Set(selectedIds);
  const selectedTasks = inboxMode
    ? matches.filter((task) => selectedIdSet.has(task.id) && task.bucketId === null
      && !task.completed && task.archivedAt === null)
    : [];
  // Preserve the baseline captured when a task was selected. Refreshing it on
  // Submit would silently approve an external edit made in the meantime.
  const selectedVersionsCurrent = selectedEntries.every(({ taskId, expected }) => {
    const task = selectedTasks.find((entry) => entry.id === taskId);
    return Boolean(task && sameTaskEditVersion(task, expected));
  });
  const selectedOwnerId = selectedTasks[0]?.projectId ?? '';
  const selectedOwnerName = data?.projects.find((planner) => planner.id === selectedOwnerId)?.name ?? '';
  const ownerBuckets = data?.buckets.filter((bucket) => bucket.projectId === selectedOwnerId) ?? [];
  const validBatchBucket = ownerBuckets.some((bucket) => bucket.id === batchBucketId);
  const visible = matches.slice(0, limit);
  const visibleOwnerTasks = visible.filter((task) => task.projectId === selectedOwnerId);
  const resetSelection = () => { setSelectedEntries([]); setBatchBucketId(''); };
  const chooseTask = (task: PlannerTaskV2, checked: boolean) => {
    if (view?.blocked || !inboxMode || (checked && selectedOwnerId && task.projectId !== selectedOwnerId)) return;
    setSelectedEntries((current) => {
      const remaining = current.filter((entry) => entry.taskId !== task.id);
      return checked && remaining.length < 100
        ? [...remaining, { taskId: task.id, expected: taskEditVersion(task) }] : remaining;
    });
    setBatchBucketId('');
  };
  // Completed or removed tasks leave the selection. Edited tasks keep the
  // original baseline and block submission until explicitly reselected.
  useEffect(() => {
    const eligible = new Set(matches.filter((task) => inboxMode && task.bucketId === null
      && !task.completed && task.archivedAt === null).map((task) => task.id));
    setSelectedEntries((current) => {
      const valid = current.filter(({ taskId }) => eligible.has(taskId));
      return valid.length === current.length ? current : valid;
    });
  }, [matches, inboxMode]);
  if (!data || !view) return null;
  return <section className="workspace-task-finder" aria-label="Scoped task finder">
    <div className="workspace-task-finder-header">
      <button type="button" className="workspace-task-finder-toggle"
        aria-expanded={expanded} aria-controls={resultsId}
        onClick={() => setExpanded((current) => !current)}>
        <span>{expanded ? 'Hide task finder' : 'Find tasks in ' + levelLabel(route.kind)}</span>
        <small>{openCount} open</small>
      </button>
      <button type="button" className="secondary-button workspace-task-focus-button" onClick={() => {
        setExpanded(true); setQuery(''); setStatus('open'); resetSelection();
        setUnassignedOnly(false); setIsFocusMode(true); setLimit(FIND_PAGE_SIZE);
      }}>Review next actions</button>
      <button type="button" className="secondary-button workspace-task-inbox-button" onClick={() => {
        setExpanded(true); setQuery(''); setStatus('open'); resetSelection();
        setUnassignedOnly(true); setIsFocusMode(false); setLimit(FIND_PAGE_SIZE);
      }}>Review unassigned ({unassignedCount})</button>
    </div>
    {expanded ? <div id={resultsId} className="workspace-task-finder-content">
      <div className="workspace-task-finder-controls">
        <label htmlFor={searchId}>Search tasks in this view
          <input id={searchId} type="search" value={query} maxLength={160} placeholder="Title, notes, planner or bucket"
            onChange={(event) => { setQuery(event.target.value); setLimit(FIND_PAGE_SIZE); resetSelection(); }} />
        </label>
        <label htmlFor={statusId}>Task status
          <select id={statusId} value={status} onChange={(event) => {
            const nextStatus = event.target.value as WorkspaceTaskSearchStatus;
            setStatus(nextStatus);
            if (nextStatus !== 'open') setIsFocusMode(false);
            setLimit(FIND_PAGE_SIZE); resetSelection();
          }}>
            <option value="open">Open</option>
            <option value="completed">Completed</option>
            <option value="all">All non-archived</option>
          </select>
        </label>
        <label className="workspace-inline-toggle">
          <input type="checkbox" checked={unassignedOnly} onChange={(event) => {
            setUnassignedOnly(event.target.checked);
            if (event.target.checked) setIsFocusMode(false);
            setLimit(FIND_PAGE_SIZE); resetSelection();
          }} />
          <span>Unassigned only</span>
        </label>
        {query || status !== 'open' || unassignedOnly || isFocusMode ? <button type="button" className="secondary-button" onClick={() => {
          setQuery(''); setStatus('open'); setUnassignedOnly(false); setIsFocusMode(false);
          setLimit(FIND_PAGE_SIZE); resetSelection();
        }}>Clear task filters</button> : null}
      </div>
      {isFocusMode ? <p className="workspace-task-focus-note" role="note">
        Local next actions: pinned first, then High → Medium → Low → No priority.
        Equal priorities keep their existing order. GitHub issue priority is not synchronized.
      </p> : null}
      <p className="workspace-task-finder-count" role="status">
        {matches.length} matching {matches.length === 1 ? 'task' : 'tasks'} in this view. Shared tasks appear once; archived tasks are excluded.
      </p>
      {inboxMode && matches.length > 0 ? <form className="workspace-batch-triage"
        aria-label="Batch inbox assignment" onSubmit={(event) => {
          event.preventDefault();
          if (view.blocked || !selectedOwnerId || !validBatchBucket || selectedTasks.length === 0
            || selectedTasks.length > 100 || !selectedVersionsCurrent
            || selectedTasks.some((task) => task.projectId !== selectedOwnerId)) return;
          view.dispatch({ type: 'WORKSPACE_ASSIGN_UNASSIGNED_TASKS', projectId: selectedOwnerId,
            bucketId: batchBucketId, tasks: selectedEntries,
            updatedAt: new Date().toISOString() });
        }}>
        <p className="workspace-helper">Select tasks from one owning planner at a time. Other planners are disabled until you clear selection.</p>
        <div className="workspace-batch-triage-actions">
          <span role="status">{selectedTasks.length} selected{selectedOwnerName ? ' · ' + selectedOwnerName : ''}</span>
          <button type="button" className="text-button" disabled={view.blocked || !selectedOwnerId
            || visibleOwnerTasks.every((task) => selectedIdSet.has(task.id)) || selectedIds.length >= 100}
            onClick={() => setSelectedEntries((current) => [
              ...current, ...visibleOwnerTasks.filter((task) =>
                !current.some((entry) => entry.taskId === task.id)).map((task) => ({
                  taskId: task.id, expected: taskEditVersion(task),
                })),
            ].slice(0, 100))}>
            Select visible from this planner
          </button>
          <button type="button" className="text-button" disabled={!selectedIds.length}
            onClick={resetSelection}>Clear selection</button>
        </div>
        {!selectedVersionsCurrent ? <p role="alert" className="workspace-helper">
          A selected task changed since selection. Clear selection and select the current tasks again.
        </p> : null}
        <div className="workspace-batch-triage-actions">
          <label>Destination bucket for selected tasks
            <select value={validBatchBucket ? batchBucketId : ''}
              onChange={(event) => setBatchBucketId(event.target.value)}
              disabled={view.blocked || !selectedOwnerId || ownerBuckets.length === 0} required>
              <option value="">Choose bucket</option>
              {ownerBuckets.map((bucket) => <option key={bucket.id} value={bucket.id}>{bucket.name}</option>)}
            </select>
          </label>
          <button type="submit" className="secondary-button" disabled={view.blocked
            || !selectedTasks.length || !validBatchBucket || !selectedVersionsCurrent}>
            Assign {selectedTasks.length} {selectedTasks.length === 1 ? 'task' : 'tasks'}
          </button>
        </div>
        {selectedOwnerId && ownerBuckets.length === 0 ? <div className="workspace-helper">
          This planner has no buckets. Create one before batch assignment.
          <button type="button" className="text-button" onClick={() => view.openPlanner(selectedOwnerId)}>
            Open owning planner
          </button>
        </div> : null}
      </form> : null}
      {visible.length ? <ul className="workspace-task-finder-results">
        {visible.map((task) => <li key={task.id}>
          {inboxMode ? <label className="workspace-batch-task-select">
            <input type="checkbox" checked={selectedIdSet.has(task.id) && selectedTasks.some((entry) => entry.id === task.id)}
              aria-label={`Select ${task.title} for batch assignment`}
              disabled={view.blocked || (Boolean(selectedOwnerId) && selectedOwnerId !== task.projectId)
                || (selectedIds.length >= 100 && !selectedIdSet.has(task.id))}
              onChange={(event) => chooseTask(task, event.target.checked)} />
            <span>Select for batch</span>
          </label> : null}
          {isFocusMode ? <small className="workspace-task-focus-rank">
            {task.pinned ? 'Pinned · ' : ''}{['No priority', 'Low priority', 'Medium priority', 'High priority'][task.priority]}
          </small> : null}
          <TaskRollupRow task={task} compact inboxTriage={inboxMode} isFocusProgress={isFocusMode} />
        </li>)}
      </ul> : <p className="workspace-empty">No matching tasks here. Try a different status or search term.</p>}
      {matches.length > limit ? <button type="button" className="secondary-button"
        onClick={() => setLimit((current) => current + FIND_PAGE_SIZE)}>
        Show more matching tasks ({matches.length - limit} remaining)
      </button> : null}
    </div> : null}
  </section>;
}

function LazyRollup({ name, route, count, initiallyOpen }: { name: string; route: WorkspaceRoute; count: number; initiallyOpen: boolean }) {
  const [open, setOpen] = useState(initiallyOpen);
  return <details className="workspace-rollup-section" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary>{name}<span>{count} open</span></summary>
    {open ? <div className="workspace-rollup-section-body"><RollupContents route={route} /></div> : null}
  </details>;
}

/** Lazily mount collapsed descendants; task identity remains in App's single snapshot. */
export function RollupContents({ route }: { route: WorkspaceRoute }) {
  const view = useWorkspaceView();
  const [limit, setLimit] = useState(24);
  const id = 'id' in route ? route.id : '';
  useEffect(() => setLimit(24), [route.kind, id]);
  if (!view?.history) return null;
  const data = view.history.data;
  if (route.kind === 'planner') return <TaskBucketGroups tasks={tasksForRoute(data, route)} />;
  const shownIds = new Set<string>();
  const sections = workspaceChildren(data, route).flatMap((child) => {
    if (child.kind === 'task') return [];
    const childRoute: WorkspaceRoute = { kind: child.kind, id: child.id };
    const tasks = tasksForRoute(data, childRoute);
    tasks.forEach((task) => shownIds.add(task.id));
    return [{ child, childRoute, count: tasks.length }];
  });
  const directShared = tasksForRoute(data, route).filter((task) => !shownIds.has(task.id));
  return <>
    {sections.slice(0, limit).map(({ child, childRoute, count }) => <LazyRollup key={child.key} name={child.name} route={childRoute} count={count} initiallyOpen={route.kind === 'project'} />)}
    {sections.length > limit ? <button type="button" className="text-button" onClick={() => setLimit((count) => count + 24)}>Show more child boards ({sections.length - limit})</button> : null}
    {directShared.length ? <section className="workspace-direct-shares"><h4>Shared across projects</h4><TaskBucketGroups tasks={directShared} /></section> : null}
    {!sections.length && !directShared.length ? <p className="workspace-empty">No planners or tasks here yet.</p> : null}
  </>;
}

export function WorkspaceOverview() {
  const view = useWorkspaceView();
  const [limit, setLimit] = useState(24);
  const scope = view?.route;
  const scopeId = scope && 'id' in scope ? scope.id : '';
  useEffect(() => setLimit(24), [scope?.kind, scopeId]);
  if (!view?.history) return null;
  const data = view.history.data;
  const route = view.route;
  const children = workspaceChildren(data, route);
  const openTasks = tasksForRoute(data, route);
  const taskCount = openTasks.length;
  const unassignedCount = openTasks.filter((task) => task.bucketId === null).length;
  const plannerIds = descendantPlannerIds(data, route);
  const directShared = route.kind === 'project' ? tasksForRoute(data, route).filter((task) => !plannerIds.has(task.projectId)) : [];
  return <section className="workspace-overview" aria-label={`${levelLabel(route.kind)} overview`}>
    <header className="workspace-overview-header">
      <div><p className="workspace-kicker">{levelLabel(route.kind)} view</p><h1>{routeName(data, route)}</h1><p>{plannerIds.size} planners · {taskCount} unique open tasks</p></div>
      <p className="workspace-boundary-note">Local planning only. Shared tasks reference one owner; child counts can overlap. GitHub issue status is not synchronized.</p>
    </header>
    {view.blockedReason ? <p role="status" className="workspace-notice">{view.blockedReason}</p> : null}
    <WorkspaceTaskFinder key={route.kind + ':' + scopeId}
      openCount={taskCount} unassignedCount={unassignedCount} />
    <div className="workspace-management"><WorkspaceCreateControls /><WorkspaceAssignExisting /><WorkspaceScopeSettings /></div>
    <div className="workspace-rollup-lanes">{children.slice(0, limit).map((child) => {
      if (child.kind === 'task') return null;
      const childRoute: WorkspaceRoute = { kind: child.kind, id: child.id };
      return <article key={child.key} className="workspace-rollup-card" data-project-color={readProjectColor(child.id) ?? defaultProjectColor(child.id)}>
        <header><small>{levelLabel(child.kind)}</small><button type="button" className="workspace-node-title" onClick={() => view.navigate(childRoute)}>{child.name}</button><span>{tasksForRoute(data, childRoute).length} open</span></header>
        <RollupContents route={childRoute} />
        <button type="button" className="secondary-button workspace-open-node" onClick={() => view.navigate(childRoute)}>Open {levelLabel(child.kind).toLowerCase()}</button>
      </article>;
    })}
      {!children.length ? <div className="workspace-empty-state"><h2>Build this level</h2><p>Create a child above or assign an existing planner. Existing data stays in All until you group it.</p></div> : null}
    </div>
    {children.length > limit ? <button type="button" className="secondary-button" onClick={() => setLimit((count) => count + 24)}>Show more boards ({children.length - limit} remaining)</button> : null}
    {directShared.length ? <section className="workspace-project-shares"><h2>Shared from outside this project</h2><TaskBucketGroups tasks={directShared} /></section> : null}
  </section>;
}
