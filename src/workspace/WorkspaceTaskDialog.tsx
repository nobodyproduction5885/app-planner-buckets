import { planningDraft, planningValues, TaskPlanningFields } from '../components/TaskPlanningFields';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { PlannerTaskV2 } from '../types/v2';
import type { WorkspaceTargetKind } from '../types/workspace';
import { useWorkspaceView } from './WorkspaceContext';
import { issueReferencesFromDescription } from '../services/issueReferences';
import { WorkspaceDialog } from './WorkspaceDialog';
import { allLinkTargets, targetKey, targetName, taskConnections, taskOrigin, targetPlannerId } from '../services/workspaceSelectors';
import { newWorkspaceId } from '../services/workspaceCommands';
import { sameTaskEditVersion, taskEditVersion, type WorkspaceTaskEditVersion } from '../services/workspaceTaskEditing';

type LeaveAction = 'close' | 'owner' | 'undo' | 'reload';
const leaveLabels: Record<LeaveAction, string> = {
  close: 'Discard and close', owner: 'Discard and open planner', undo: 'Discard draft and undo', reload: 'Discard and reload task',
};

/** A draft survives snapshot updates; only a matching committed edit advances its baseline. */
function TaskEditorSession({ taskId, task, onClose }: { taskId: string; task: PlannerTaskV2 | undefined; onClose: () => void }) {
  const view = useWorkspaceView();
  const [baseline, setBaseline] = useState<WorkspaceTaskEditVersion | null>(() => task ? taskEditVersion(task) : null);
  const [planning, setPlanning] = useState(() => planningDraft(task));
  const [title, setTitle] = useState(task?.title ?? '');
  const [description, setDescription] = useState(task?.description ?? '');
  const [bucketId, setBucketId] = useState(task?.bucketId ?? '');
  const [transferPlannerId, setTransferPlannerId] = useState('');
  const [transferBucketId, setTransferBucketId] = useState('');
  const [submitted, setSubmitted] = useState<WorkspaceTaskEditVersion | null>(null);
  const [pendingLeave, setPendingLeave] = useState<LeaveAction | null>(null);
  const [query, setQuery] = useState('');
  const [targetKind, setTargetKind] = useState<WorkspaceTargetKind>('project');
  const [selectedTarget, setSelectedTarget] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const continueButton = useRef<HTMLButtonElement>(null);
  const data = view?.history?.data;
  const draftVersion = baseline ? { ...planningValues(planning), projectId: baseline.projectId, title: title.trim(), description: description.trim(), bucketId: bucketId || null } : null;
  const dirty = Boolean(baseline && draftVersion && !sameTaskEditVersion(baseline, draftVersion));
  const ownCommitVisible = Boolean(submitted && task && sameTaskEditVersion(task, submitted));
  const stale = Boolean(task && baseline && !sameTaskEditVersion(task, baseline) && !ownCommitVisible);
  const bucketValid = bucketId === '' || Boolean(task && data?.buckets.some((bucket) => bucket.id === bucketId && bucket.projectId === task.projectId));
  const transferPlanners = data?.projects.filter((planner) => planner.id !== task?.projectId) ?? [];
  const transferPlannerValid = transferPlanners.some((planner) => planner.id === transferPlannerId);
  const transferBuckets = transferPlannerValid
    ? data?.buckets.filter((bucket) => bucket.projectId === transferPlannerId) ?? [] : [];
  const transferBucketValid = !transferBucketId || transferBuckets.some((bucket) => bucket.id === transferBucketId);
  const canTransfer = Boolean(task && task.archivedAt === null && baseline && view && !view.blocked
    && !stale && !dirty && !submitted && transferPlannerValid && transferBucketValid);
  const targets = useMemo(() => data ? allLinkTargets(data) : [], [data]);
  const connections = data ? taskConnections(data, taskId) : [];
  const savedIssueReferences = useMemo(() => issueReferencesFromDescription(task?.description ?? ''), [task?.description]);
  const ownTargets = new Set(connections.filter((entry) => !entry.incoming).map((entry) => targetKey(entry.other)));
  const search = query.trim().replace(/^@/, '').toLowerCase();
  const matching = data ? targets.filter((target) => target.kind === targetKind
    && !(target.kind === 'task' && target.id === taskId) && !ownTargets.has(targetKey(target))
    && `${targetName(data, target)} ${target.id}`.toLowerCase().includes(search)) : [];
  const options = matching.slice(0, 100);

  useEffect(() => setSelectedTarget(''), [query, targetKind]);
  // A completed move changes task.projectId. Any previous destination/bucket
  // chooser selection is stale at that point, so start the next move fresh.
  useEffect(() => { setTransferPlannerId(''); setTransferBucketId(''); }, [task?.projectId]);
  useLayoutEffect(() => { if (pendingLeave) continueButton.current?.focus(); }, [pendingLeave]);
  useEffect(() => {
    if (submitted && task && sameTaskEditVersion(task, submitted)) {
      setBaseline(taskEditVersion(task)); setPlanning(planningDraft(task)); setSubmitted(null);
      setMessage('Task updated in the planner. Save status above reports whether it is stored.');
    } else if (!dirty && !submitted && task && baseline && !sameTaskEditVersion(task, baseline)) {
      setBaseline(taskEditVersion(task)); setPlanning(planningDraft(task)); setTitle(task.title); setDescription(task.description); setBucketId(task.bucketId ?? '');
    }
  }, [task, submitted, dirty, baseline]);

  const reload = () => {
    if (!task) return;
    setBaseline(taskEditVersion(task)); setPlanning(planningDraft(task)); setTitle(task.title); setDescription(task.description); setBucketId(task.bucketId ?? '');
    setSubmitted(null); setMessage(null);
  };
  const performLeave = (action: LeaveAction) => {
    setPendingLeave(null);
    if (action === 'close') onClose();
    else if (action === 'owner' && task) { onClose(); view?.openPlanner(task.projectId); }
    else if (action === 'undo') { reload(); view?.undo(); }
    else if (action === 'reload') reload();
  };
  const requestLeave = (action: LeaveAction) => { if (dirty) setPendingLeave(action); else performLeave(action); };
  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!view || view.blocked || !task || !baseline || !draftVersion || stale || !dirty || !bucketValid || !title.trim()) return;
    setSubmitted(draftVersion); setMessage('Task update submitted; awaiting the canonical snapshot.');
    view.dispatch({ type: 'WORKSPACE_EDIT_TASK', taskId, expected: baseline,
      draft: { priority: draftVersion.priority, resourceTags: draftVersion.resourceTags,
        title: draftVersion.title, description: draftVersion.description, bucketId: draftVersion.bucketId },
      updatedAt: new Date().toISOString() });
  };

  const transferTask = (event: FormEvent) => {
    event.preventDefault();
    if (!view || !baseline || !canTransfer) return;
    setMessage('Owner transfer submitted. The existing save status reports persistence; Undo restores the previous owner.');
    view.dispatch({ type: 'WORKSPACE_TRANSFER_TASK', taskId, expected: baseline,
      destinationPlannerId: transferPlannerId, destinationBucketId: transferBucketId || null,
      updatedAt: new Date().toISOString() });
  };

  return <WorkspaceDialog open title="Task and shared references" onClose={() => requestLeave('close')}>
    <div className="workspace-task-dialog-body">
      {pendingLeave ? <section className="workspace-draft-confirm" role="alert" aria-label="Unsaved task changes">
        <strong>Discard unsaved task changes?</strong><p>Your draft has not been applied. Shared references already added or removed are separate saved-state changes.</p>
        <div className="workspace-form-actions">
          <button ref={continueButton} type="button" className="secondary-button" onClick={() => setPendingLeave(null)}>Continue editing</button>
          <button type="button" className="secondary-button danger" onClick={() => performLeave(pendingLeave)}>{leaveLabels[pendingLeave]}</button>
        </div>
      </section> : null}
      {!task ? <p role="alert">This task is no longer available. Any unsaved draft remains below; no replacement task was created.</p> : null}
      {stale ? <section className="workspace-draft-conflict" role="alert"><strong>The task changed after this draft was opened.</strong>
        <p>Your draft was retained and cannot overwrite the current task. Reload the current task to continue.</p>
        <button type="button" className="secondary-button" onClick={() => requestLeave('reload')}>Reload current task</button>
      </section> : null}
      {task && data ? <p className="workspace-helper">One task, one owner: {taskOrigin(data, task)}. Editing or completing it updates every rollup reference.</p> : null}
      {view?.blockedReason ? <p role="status" className="workspace-notice">{view.blockedReason}</p> : null}
      <form onSubmit={save}><fieldset disabled={view?.blocked ?? true}>
        <legend>Canonical task</legend>
        <label>Task title<input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={160} required /></label>
        <label>Description<textarea value={description} onChange={(event) => setDescription(event.target.value)} rows={3} /></label>
        <TaskPlanningFields value={planning} onChange={setPlanning} />
        <label>Owner bucket<select value={bucketId} onChange={(event) => setBucketId(event.target.value)}>
          <option value="">Unassigned</option>
          {!bucketValid && bucketId ? <option value={bucketId} disabled>Previously selected bucket is unavailable</option> : null}
          {data?.buckets.filter((bucket) => bucket.projectId === task?.projectId).map((bucket) => <option key={bucket.id} value={bucket.id}>{bucket.name}</option>)}
        </select></label>
        <div className="workspace-form-actions">
          <button type="submit" className="primary-button" disabled={!task || stale || !bucketValid || !dirty || !title.trim()}>Save task</button>
          <button type="button" className="secondary-button" disabled={!task} onClick={() => {
            if (task) view?.dispatch({ type: 'TOGGLE_TASK', projectId: task.projectId, taskId, updatedAt: new Date().toISOString() });
          }}>{task?.completed ? 'Mark incomplete' : 'Mark complete'}</button>
        </div>
      </fieldset></form>
      {message ? <p className="workspace-helper" role="status">{message}</p> : null}
      {task && data && transferPlanners.length > 0 ? <section className="workspace-transfer-editor" aria-label="Change task owner">
        <h3>Move to another planner</h3>
        <p className="workspace-helper">Move this task, not a copy, to a different owning planner. The task ID and @ references stay intact. Undo restores the previous owner.</p>
        <form aria-label="Move task to another planner" onSubmit={transferTask}>
          <fieldset disabled={view?.blocked ?? true}>
            <label>Destination planner
              <select value={transferPlannerValid ? transferPlannerId : ''} onChange={(event) => {
                setTransferPlannerId(event.target.value); setTransferBucketId('');
              }} required>
                <option value="">Choose a different planner</option>
                {transferPlanners.map((planner) => <option key={planner.id} value={planner.id}>
                  {planner.name} · {planner.id.slice(-6)}
                </option>)}
              </select>
            </label>
            {transferPlannerValid ? <label>Destination bucket
              <select value={transferBucketValid ? transferBucketId : ''} onChange={(event) => setTransferBucketId(event.target.value)}>
                <option value="">Unassigned</option>
                {transferBuckets.map((bucket) => <option key={bucket.id} value={bucket.id}>{bucket.name}</option>)}
              </select>
            </label> : null}
            {dirty ? <p className="workspace-helper" role="status">Save or discard your unsaved task edits before moving its owner.</p> : null}
            <button type="submit" className="secondary-button" disabled={!canTransfer}>Move task</button>
          </fieldset>
        </form>
      </section> : null}
      {savedIssueReferences.length > 0 ? <section className="workspace-link-editor" aria-label="Source issues">
        <h3>Source issues</h3>
        <p className="workspace-helper">References from this task's saved description. GitHub retains the current issue state; Planner does not fetch or synchronize it.</p>
        <ul className="workspace-link-list">{savedIssueReferences.map((reference) => (
          <li key={reference.url}>
            <a href={reference.url} target="_blank" rel="noopener noreferrer">
              Open {reference.owner}/{reference.repository} #{reference.issue}
            </a>
            <small>Not checked here</small>
          </li>
        ))}</ul>
      </section> : null}
      {task && data && view ? <section className="workspace-link-editor" aria-label="Shared references">
        <h3>@ Shared references</h3>
        <p className="workspace-helper">Choose exact targets. References share this task without copying it. Names and optional repository labels follow renames; title text never silently assigns a target.</p>
        <form onSubmit={(event) => {
          event.preventDefault(); if (view.blocked) return;
          const target = options.find((entry) => targetKey(entry) === selectedTarget); if (!target) return;
          view.dispatch({ type: 'WORKSPACE_LINK_TASK', id: newWorkspaceId(data), taskId, target }); setSelectedTarget('');
        }}><fieldset disabled={view.blocked}>
          <legend>Link to a project, planner, bucket or task</legend>
          <label>Target type<select value={targetKind} onChange={(event) => setTargetKind(event.target.value as WorkspaceTargetKind)}>
            <option value="project">Project</option><option value="planner">Planner</option><option value="bucket">Bucket</option><option value="task">Task</option>
          </select></label>
          <label>Find an @ target<input type="search" placeholder="@ name or repository" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
          <label>Exact target<select value={selectedTarget} onChange={(event) => setSelectedTarget(event.target.value)}>
            <option value="">Choose a target explicitly</option>
            {options.map((target) => {
              const owner = targetPlannerId(data, target);
              const planner = owner && target.kind !== 'planner' ? data.projects.find((entry) => entry.id === owner)?.name : null;
              return <option key={targetKey(target)} value={targetKey(target)}>@{targetName(data, target)}{planner ? ` / ${planner}` : ''} · {target.id.slice(-8)}</option>;
            })}
          </select></label>
          <button type="submit" className="secondary-button" disabled={!options.some((entry) => targetKey(entry) === selectedTarget)}>Add shared reference</button>
        </fieldset></form>
        <p className="workspace-helper">{matching.length} matching targets.{matching.length > options.length ? ' First 100 shown; narrow the search to select an exact target.' : ''}</p>
        <ul className="workspace-link-list">{connections.map(({ link, other, incoming }) => <li key={link.id}>
          <span>{incoming ? 'Linked from ' : 'Shared with '}<strong>@{targetName(data, other)}</strong><small>{other.kind}</small></span>
          <button type="button" className="text-button" disabled={view.blocked} onClick={() => view.dispatch({ type: 'WORKSPACE_UNLINK_TASK', linkId: link.id })}>Remove reference</button>
        </li>)}</ul>
        {!connections.length ? <p className="workspace-empty">No shared references yet.</p> : null}
      </section> : null}
      <div className="workspace-form-actions">
        <button type="button" className="secondary-button" disabled={!task} onClick={() => requestLeave('owner')}>Open owning planner</button>
        <button type="button" className="text-button" disabled={!view || view.blocked || !view.history?.canUndo} onClick={() => requestLeave('undo')}>Undo last change</button>
      </div>
    </div>
  </WorkspaceDialog>;
}

export function WorkspaceTaskDialog({ taskId, onClose }: { taskId: string | null; onClose: () => void }) {
  const view = useWorkspaceView();
  if (taskId === null) return null;
  const task = view?.history?.data.tasks.find((entry) => entry.id === taskId);
  return <TaskEditorSession key={taskId} taskId={taskId} task={task} onClose={onClose} />;
}
