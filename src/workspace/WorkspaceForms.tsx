import { useEffect, useState, type FormEvent } from 'react';
import type { WorkspaceRoute } from '../types/workspace';
import { useWorkspaceView } from './WorkspaceContext';
import { makeBucket, makePlanner, makeTask, newWorkspaceId } from '../services/workspaceCommands';
import { validRepositoryLabel, workspaceOf } from '../services/workspaceModel';
import { descendantPlannerIds, parentRoute, plannerParent, routeName } from '../services/workspaceSelectors';
import { WorkspaceColorSettings } from './WorkspaceColorSettings';

type CreateKind = 'area' | 'project' | 'planner' | 'bucket' | 'task';
const creationKinds = (route: WorkspaceRoute): CreateKind[] => route.kind === 'all' ? ['area', 'project', 'planner', 'task']
  : route.kind === 'area' ? ['project', 'task'] : route.kind === 'project' ? ['planner', 'task'] : ['task', 'bucket'];
const routeId = (route: WorkspaceRoute): string => 'id' in route ? route.id : '';

export function WorkspaceCreateControls() {
  const view = useWorkspaceView();
  const route = view?.route ?? { kind: 'all' as const };
  const scopeId = routeId(route);
  const [kind, setKind] = useState<CreateKind>('area');
  const [name, setName] = useState('');
  const [bucketId, setBucketId] = useState('');
  const [destinationPlannerId, setDestinationPlannerId] = useState('');
  const [created, setCreated] = useState<{ kind: CreateKind; id: string } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    setName(''); setBucketId(''); setDestinationPlannerId('');
    setMessage(null); setKind(creationKinds(route)[0]);
  }, [route.kind, scopeId]);
  useEffect(() => {
    if (!created || !view?.history) return;
    const data = view.history.data;
    const exists = created.kind === 'task' ? data.tasks.some((item) => item.id === created.id)
      : created.kind === 'bucket' ? data.buckets.some((item) => item.id === created.id)
        : created.kind === 'planner' ? data.projects.some((item) => item.id === created.id)
          : data.workspace?.groups.some((item) => item.id === created.id);
    if (!exists) return;
    setCreated(null);
    setMessage(`Created ${created.kind}.`);
    if (created.kind === 'task') view.openTask(created.id);
    else if (created.kind === 'planner') view.openPlanner(created.id);
    else if (created.kind === 'area' || created.kind === 'project') view.navigate({ kind: created.kind, id: created.id });
  }, [created, view]);
  if (!view?.history) return null;
  const data = view.history.data;
  const kinds = creationKinds(route);
  const selectedKind = kinds.includes(kind) ? kind : kinds[0];
  // The target planner owns every new task. A higher-level route never
  // guesses the active planner or silently creates an ungrouped task.
  const eligiblePlannerIds = descendantPlannerIds(data, route);
  const eligiblePlanners = data.projects.filter((planner) => eligiblePlannerIds.has(planner.id));
  const taskPlannerId = route.kind === 'planner' ? route.id : destinationPlannerId;
  const taskOwnerValid = selectedKind !== 'task' || eligiblePlanners.some((planner) => planner.id === taskPlannerId);
  const destinationBuckets = selectedKind === 'task' && taskOwnerValid
    ? data.buckets.filter((bucket) => bucket.projectId === taskPlannerId)
    : [];
  const canSubmit = Boolean(name.trim()) && taskOwnerValid
    && (selectedKind !== 'task' || !bucketId || destinationBuckets.some((bucket) => bucket.id === bucketId));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (view.blocked || !canSubmit) return;
    const timestamp = new Date().toISOString();
    const title = name.trim();
    if (selectedKind === 'area' || selectedKind === 'project') {
      const id = newWorkspaceId(data);
      view.dispatch({ type: 'WORKSPACE_ADD_GROUP', group: { id, kind: selectedKind, name: title,
        parentId: selectedKind === 'project' && route.kind === 'area' ? route.id : null } });
      setCreated({ kind: selectedKind, id });
    } else if (selectedKind === 'planner') {
      const planner = makePlanner(data, title, timestamp);
      view.dispatch({ type: 'WORKSPACE_CREATE_PLANNER', planner, projectId: route.kind === 'project' ? route.id : null });
      setCreated({ kind: selectedKind, id: planner.id });
    } else if (route.kind === 'planner' && selectedKind === 'bucket') {
      const bucket = makeBucket(data, route.id, title, timestamp);
      view.dispatch({ type: 'ADD_BUCKET', bucket }); setCreated({ kind: selectedKind, id: bucket.id });
    } else if (selectedKind === 'task' && taskOwnerValid) {
      const task = makeTask(data, taskPlannerId, bucketId || null, title, timestamp);
      view.dispatch({ type: 'ADD_TASK', task }); setCreated({ kind: 'task', id: task.id });
    }
    setName('');
  };
  return <form className="workspace-create-form" aria-label="Create at this level" onSubmit={submit}><fieldset disabled={view.blocked}>
    <legend>Create at this level</legend>
    <label>Type<select value={selectedKind} onChange={(event) => setKind(event.target.value as CreateKind)}>
      {kinds.map((value) => <option key={value} value={value}>{value[0].toUpperCase() + value.slice(1)}</option>)}
    </select></label>
    <label>Name<input value={name} onChange={(event) => setName(event.target.value)} required
      maxLength={selectedKind === 'task' ? 160 : selectedKind === 'area' || selectedKind === 'project' ? 120 : 80}
      placeholder={`New ${selectedKind}`} onKeyDown={(event) => { if (event.key === 'Enter' && event.nativeEvent.isComposing) event.preventDefault(); }} /></label>
    {selectedKind === 'task' && route.kind !== 'planner' ? <label>Owning planner
      <select value={eligiblePlannerIds.has(destinationPlannerId) ? destinationPlannerId : ''}
        onChange={(event) => { setDestinationPlannerId(event.target.value); setBucketId(''); }}
        disabled={eligiblePlanners.length === 0} required>
        <option value="">Choose a planner</option>
        {eligiblePlanners.map((planner) => <option key={planner.id} value={planner.id}>{planner.name} · {planner.id.slice(-6)}</option>)}
      </select>
    </label> : null}
    {selectedKind === 'task' && taskOwnerValid ? <label>Bucket
      <select value={destinationBuckets.some((bucket) => bucket.id === bucketId) ? bucketId : ''}
        onChange={(event) => setBucketId(event.target.value)}>
        <option value="">Unassigned</option>
        {destinationBuckets.map((bucket) => <option key={bucket.id} value={bucket.id}>{bucket.name}</option>)}
      </select>
    </label> : null}
    {selectedKind === 'task' && !taskOwnerValid ? <p className="workspace-helper">
      {eligiblePlanners.length ? 'Choose the planner that will own this task.'
        : 'No planner belongs to this level yet. Create or move a planner here first.'}
    </p> : null}
    <button type="submit" className="primary-button" disabled={view.blocked || !canSubmit}>Create {selectedKind}</button>
  </fieldset>{message ? <p role="status">{message}</p> : null}</form>;
}

export function WorkspaceAssignExisting() {
  const view = useWorkspaceView();
  const [selected, setSelected] = useState('');
  const route = view?.route ?? { kind: 'all' as const };
  const scopeId = routeId(route);
  useEffect(() => setSelected(''), [route.kind, scopeId]);
  if (!view?.history || (route.kind !== 'area' && route.kind !== 'project')) return null;
  const data = view.history.data;
  const workspace = workspaceOf(data);
  const items = route.kind === 'project'
    ? data.projects.filter((entry) => plannerParent(data, entry.id) !== scopeId)
    : workspace.groups.filter((entry) => entry.kind === 'project' && entry.parentId !== scopeId);
  const noun = route.kind === 'project' ? 'planner' : 'project';
  const emptyHint = noun === 'project'
    ? 'No existing projects to move. Create a Project at this level first.'
    : 'No planners are available to move into this Project.';
  return <form className="workspace-assign-form" onSubmit={(event) => {
    event.preventDefault();
    if (view.blocked || !items.some((item) => item.id === selected)) return;
    if (route.kind === 'project') view.dispatch({ type: 'WORKSPACE_ASSIGN_PLANNER', plannerId: selected, projectId: scopeId });
    else {
      const group = workspace.groups.find((entry) => entry.id === selected);
      if (group) view.dispatch({ type: 'WORKSPACE_UPDATE_GROUP', groupId: group.id, name: group.name, parentId: scopeId });
    }
    setSelected('');
  }}><fieldset disabled={view.blocked}>
    <legend>Use an existing {noun}</legend>
    <label>{noun === 'planner' ? 'Planner' : 'Project'}<select value={selected} disabled={items.length === 0} onChange={(event) => setSelected(event.target.value)}>
      <option value="">Choose an existing {noun}</option>
      {items.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.id.slice(-6)}</option>)}
    </select></label>
    <button type="submit" className="secondary-button" disabled={!items.some((item) => item.id === selected)}>Move into this {route.kind}</button>
  </fieldset>{items.length === 0 ? <p className="workspace-helper">{emptyHint}</p> : null}
    <p className="workspace-helper">Changes grouping only; no planner, bucket or task is deleted.</p></form>;
}

export function WorkspaceScopeSettings() {
  const view = useWorkspaceView();
  const route = view?.route ?? { kind: 'all' as const };
  const scopeId = routeId(route);
  const data = view?.history?.data;
  const nodeName = data ? routeName(data, route) : '';
  const [name, setName] = useState(nodeName);
  const [parent, setParent] = useState('');
  const [repo, setRepo] = useState('');
  const [confirmRemove, setConfirmRemove] = useState(false);
  useEffect(() => {
    if (!data || route.kind === 'all') return;
    setName(nodeName);
    setParent(route.kind === 'planner' ? plannerParent(data, scopeId) ?? '' : data.workspace?.groups.find((group) => group.id === scopeId)?.parentId ?? '');
    setRepo(data.workspace?.repositoryLabels.find((binding) => binding.kind === route.kind && binding.id === scopeId)?.label ?? '');
    setConfirmRemove(false);
  }, [route.kind, scopeId, nodeName, data?.workspace]);
  if (!view?.history || !data || route.kind === 'all') return null;
  const workspace = workspaceOf(data);
  const parents = workspace.groups.filter((group) => group.kind === (route.kind === 'planner' ? 'project' : 'area'));
  const actualParent = workspace.groups.find((entry) => entry.id === scopeId)?.parentId ?? null;
  const labelKind = route.kind === 'planner' ? 'planner' : 'project';
  return <details className="workspace-scope-settings"><summary>{route.kind[0].toUpperCase() + route.kind.slice(1)} settings</summary>
    <fieldset disabled={view.blocked}>
      <form onSubmit={(event) => {
        event.preventDefault(); if (!name.trim() || view.blocked) return;
        if (route.kind === 'planner') view.dispatch({ type: 'RENAME_PROJECT', projectId: scopeId, name: name.trim(), updatedAt: new Date().toISOString() });
        else view.dispatch({ type: 'WORKSPACE_UPDATE_GROUP', groupId: scopeId, name: name.trim(), parentId: actualParent });
      }}><label>Name<input value={name} onChange={(event) => setName(event.target.value)} maxLength={route.kind === 'planner' ? 80 : 120} required /></label>
        <button type="submit" className="secondary-button" disabled={!name.trim()}>Save name</button></form>
      {route.kind !== 'area' ? <form onSubmit={(event) => {
        event.preventDefault(); if (view.blocked) return;
        if (route.kind === 'planner') view.dispatch({ type: 'WORKSPACE_ASSIGN_PLANNER', plannerId: scopeId, projectId: parent || null });
        else view.dispatch({ type: 'WORKSPACE_UPDATE_GROUP', groupId: scopeId, name: nodeName, parentId: parent || null });
      }}><label>{route.kind === 'planner' ? 'Parent project' : 'Parent area'}<select value={parent} onChange={(event) => setParent(event.target.value)}>
          <option value="">Ungrouped (All)</option>{parents.map((group) => <option key={group.id} value={group.id}>{group.name} · {group.id.slice(-6)}</option>)}
        </select></label><button type="submit" className="secondary-button">Save grouping</button></form> : null}
      {route.kind !== 'area' ? <form onSubmit={(event) => {
        event.preventDefault();
        if (!view.blocked && (!repo.trim() || validRepositoryLabel(repo.trim()))) view.dispatch({ type: 'WORKSPACE_REPOSITORY_LABEL', kind: labelKind, id: scopeId, label: repo.trim() });
      }}><label>Repository label (optional)<input value={repo} onChange={(event) => setRepo(event.target.value)} maxLength={160} placeholder="owner/repository" /></label>
        <p className="workspace-helper">A local label only. Linked task captions use it automatically; no remote repository is accessed.</p>
        <button type="submit" className="secondary-button" disabled={Boolean(repo.trim()) && !validRepositoryLabel(repo.trim())}>Save repository label</button></form> : null}
      {route.kind !== 'planner' ? <div className="workspace-remove-group">
        {!confirmRemove ? <button type="button" className="text-button danger" onClick={() => setConfirmRemove(true)}>Remove grouping</button>
          : <><p>Ungroup “{nodeName}”? Planners and tasks remain. References targeting this grouping are removed. Undo can restore the grouping.</p>
            <button type="button" className="secondary-button" onClick={() => setConfirmRemove(false)}>Cancel</button>
            <button type="button" className="secondary-button danger" onClick={() => {
              const parentView = parentRoute(data, route); view.dispatch({ type: 'WORKSPACE_REMOVE_GROUP', groupId: scopeId }); view.navigate(parentView);
            }}>Ungroup and keep contents</button></>}
      </div> : null}
    </fieldset>
    <WorkspaceColorSettings key={scopeId} id={scopeId} name={nodeName} />
  </details>;
}
