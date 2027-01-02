import type { PlannerDataV2, PlannerTaskV2 } from '../types/v2';
import type { WorkspaceRoute, WorkspaceTarget, SharedTaskLink } from '../types/workspace';
import { targetKey, workspaceOf } from './workspaceModel';

export interface WorkspaceChild {
  key: string;
  kind: 'area' | 'project' | 'planner' | 'task';
  id: string;
  name: string;
}
export const isOpenTask = (task: PlannerTaskV2): boolean => !task.completed && task.archivedAt === null;

export function plannerParent(data: PlannerDataV2, plannerId: string): string | null {
  return data.workspace?.memberships.find((entry) => entry.plannerId === plannerId)?.projectId ?? null;
}
export function routeExists(data: PlannerDataV2, route: WorkspaceRoute): boolean {
  if (route.kind === 'all') return true;
  if (route.kind === 'planner') return data.projects.some((entry) => entry.id === route.id);
  return Boolean(data.workspace?.groups.some((entry) => entry.id === route.id && entry.kind === route.kind));
}
export function routeName(data: PlannerDataV2, route: WorkspaceRoute): string {
  if (route.kind === 'all') return 'All';
  if (route.kind === 'planner') return data.projects.find((entry) => entry.id === route.id)?.name ?? 'Missing planner';
  return data.workspace?.groups.find((entry) => entry.id === route.id)?.name ?? 'Missing group';
}
export function parentRoute(data: PlannerDataV2, route: WorkspaceRoute): WorkspaceRoute {
  if (route.kind === 'planner') {
    const parent = plannerParent(data, route.id);
    return parent ? { kind: 'project', id: parent } : { kind: 'all' };
  }
  if (route.kind === 'project') {
    const parent = data.workspace?.groups.find((entry) => entry.id === route.id)?.parentId;
    return parent ? { kind: 'area', id: parent } : { kind: 'all' };
  }
  return { kind: 'all' };
}
export function routeTrail(data: PlannerDataV2, route: WorkspaceRoute): WorkspaceRoute[] {
  const result = [route];
  let current = route;
  for (let depth = 0; current.kind !== 'all' && depth < 3; depth += 1) {
    current = parentRoute(data, current);
    result.unshift(current);
  }
  return result;
}
export function descendantPlannerIds(data: PlannerDataV2, route: WorkspaceRoute): Set<string> {
  const workspace = workspaceOf(data);
  if (route.kind === 'all') return new Set(data.projects.map((entry) => entry.id));
  if (route.kind === 'planner') return new Set([route.id]);
  const groupIds = route.kind === 'project'
    ? new Set([route.id])
    : new Set(workspace.groups.filter((entry) => entry.kind === 'project' && entry.parentId === route.id).map((entry) => entry.id));
  return new Set(workspace.memberships.filter((entry) => groupIds.has(entry.projectId)).map((entry) => entry.plannerId));
}
export function targetPlannerId(data: PlannerDataV2, target: WorkspaceTarget): string | null {
  if (target.kind === 'planner') return target.id;
  if (target.kind === 'bucket') return data.buckets.find((entry) => entry.id === target.id)?.projectId ?? null;
  if (target.kind === 'task') return data.tasks.find((entry) => entry.id === target.id)?.projectId ?? null;
  return null;
}
export function repositoryLabel(data: PlannerDataV2, target: WorkspaceTarget): string | null {
  const workspace = workspaceOf(data);
  const plannerId = targetPlannerId(data, target);
  const direct = plannerId ? workspace.repositoryLabels.find((entry) => entry.kind === 'planner' && entry.id === plannerId)?.label : null;
  if (direct) return direct;
  const projectId = target.kind === 'project' ? target.id : plannerId ? plannerParent(data, plannerId) : null;
  return workspace.repositoryLabels.find((entry) => entry.kind === 'project' && entry.id === projectId)?.label ?? null;
}
export function targetName(data: PlannerDataV2, target: WorkspaceTarget): string {
  let name: string;
  if (target.kind === 'project') name = data.workspace?.groups.find((entry) => entry.id === target.id)?.name ?? 'Missing project';
  else if (target.kind === 'planner') name = data.projects.find((entry) => entry.id === target.id)?.name ?? 'Missing planner';
  else if (target.kind === 'bucket') name = data.buckets.find((entry) => entry.id === target.id)?.name ?? 'Missing bucket';
  else name = data.tasks.find((entry) => entry.id === target.id)?.title ?? 'Missing task';
  const repo = repositoryLabel(data, target);
  return `${name}${repo ? ` · ${repo}` : ''}`;
}
export function taskOrigin(data: PlannerDataV2, task: PlannerTaskV2): string {
  const planner = data.projects.find((entry) => entry.id === task.projectId)?.name ?? 'Planner';
  const bucket = task.bucketId ? data.buckets.find((entry) => entry.id === task.bucketId)?.name ?? 'Bucket' : 'Unassigned';
  return `${planner} / ${bucket}`;
}
function targetInRoute(data: PlannerDataV2, target: WorkspaceTarget, route: WorkspaceRoute, planners: Set<string>): boolean {
  if (route.kind === 'all') return true;
  const targetPlanner = targetPlannerId(data, target);
  if (targetPlanner) return planners.has(targetPlanner);
  if (target.kind !== 'project') return false;
  if (route.kind === 'project') return route.id === target.id;
  if (route.kind === 'area') return data.workspace?.groups.find((entry) => entry.id === target.id)?.parentId === route.id;
  return false;
}

/** Live projections; shared references are deduplicated by canonical task ID. */
export function tasksForRoute(data: PlannerDataV2, route: WorkspaceRoute, openOnly = true): PlannerTaskV2[] {
  const planners = descendantPlannerIds(data, route);
  const sharedIds = new Set(workspaceOf(data).taskLinks
    .filter((link) => targetInRoute(data, link.target, route, planners)).map((link) => link.taskId));
  return data.tasks.filter((task) => (planners.has(task.projectId) || sharedIds.has(task.id))
    && (openOnly ? isOpenTask(task) : task.archivedAt === null));
}

export type WorkspaceTaskSearchStatus = 'open' | 'completed' | 'all';

/** Find canonical, non-archived tasks reachable from a hierarchy level.
 * This reuses the same ID-deduplicated shared-task projection as rollups.
 * Search never creates a task, follows external links, or changes the snapshot.
 */
export function searchTasksForRoute(
  data: PlannerDataV2,
  route: WorkspaceRoute,
  query: string,
  status: WorkspaceTaskSearchStatus = 'open',
  unassignedOnly = false,
): PlannerTaskV2[] {
  const terms = query.normalize('NFKC').trim().toLowerCase().split(/\s+/).filter(Boolean);
  return tasksForRoute(data, route, false).filter((task) => {
    if (status === 'open' && task.completed) return false;
    if (status === 'completed' && !task.completed) return false;
    if (unassignedOnly && task.bucketId !== null) return false;
    if (terms.length === 0) return true;
    const searchable = [
      task.title,
      task.description,
      taskOrigin(data, task),
      ...task.resourceTags,
    ].join(' ').normalize('NFKC').toLowerCase();
    return terms.every((term) => searchable.includes(term));
  });
}

/** A local-only queue of open canonical tasks. Pinned items outrank high
 * priority, then task priority (3..0); equal ranks keep source order.
 * The function is a projection, never a new persisted task status.
 */
export function rankOpenTasksForFocus(tasks: readonly PlannerTaskV2[]): PlannerTaskV2[] {
  return tasks.filter(isOpenTask).sort((left, right) =>
    Number(right.pinned) - Number(left.pinned) || right.priority - left.priority);
}

export function workspaceChildren(data: PlannerDataV2, route: WorkspaceRoute): WorkspaceChild[] {
  const workspace = workspaceOf(data);
  if (route.kind === 'planner') return tasksForRoute(data, route).map((task) => ({ key: `task:${task.id}`, kind: 'task', id: task.id, name: task.title }));
  if (route.kind === 'project') {
    const members = descendantPlannerIds(data, route);
    return data.projects.filter((entry) => members.has(entry.id)).map((entry) => ({ key: `planner:${entry.id}`, kind: 'planner', id: entry.id, name: entry.name }));
  }
  if (route.kind === 'area') return workspace.groups.filter((entry) => entry.kind === 'project' && entry.parentId === route.id)
    .map((entry) => ({ key: `project:${entry.id}`, kind: 'project', id: entry.id, name: entry.name }));
  return [
    ...workspace.groups.filter((entry) => entry.parentId === null).map((entry) => ({ key: `${entry.kind}:${entry.id}`, kind: entry.kind, id: entry.id, name: entry.name })),
    ...data.projects.filter((entry) => !workspace.memberships.some((member) => member.plannerId === entry.id))
      .map((entry) => ({ key: `planner:${entry.id}`, kind: 'planner' as const, id: entry.id, name: entry.name })),
  ];
}

export function allLinkTargets(data: PlannerDataV2): WorkspaceTarget[] {
  return [
    ...workspaceOf(data).groups.filter((entry) => entry.kind === 'project').map((entry) => ({ kind: 'project' as const, id: entry.id })),
    ...data.projects.map((entry) => ({ kind: 'planner' as const, id: entry.id })),
    ...data.buckets.map((entry) => ({ kind: 'bucket' as const, id: entry.id })),
    ...data.tasks.filter((entry) => entry.archivedAt === null).map((entry) => ({ kind: 'task' as const, id: entry.id })),
  ];
}
export interface LinkOption {
  target: WorkspaceTarget;
  label: string;
  ownerName?: string;
}

/** Scan only the chosen kind once. Count every match but keep at most one page. */
export function searchLinkTargets(
  data: PlannerDataV2,
  taskId: string,
  kind: WorkspaceTarget['kind'],
  query: string,
): { count: number; options: LinkOption[] } {
  const workspace = workspaceOf(data);
  const linked = new Set(workspace.taskLinks.filter(link => link.taskId === taskId && link.target.kind === kind)
    .map(link => link.target.id));
  const labels = new Map(workspace.repositoryLabels.map(entry => [targetKey(entry), entry.label]));
  const parents = new Map(workspace.memberships.map(entry => [entry.plannerId, entry.projectId]));
  const planners = new Map(data.projects.map(entry => [entry.id, entry.name]));
  const search = query.trim().replace(/^@/, '').toLowerCase();
  const options: LinkOption[] = [];
  let count = 0;
  const visit = (id: string, name: string, plannerId?: string) => {
    if (linked.has(id) || (kind === 'task' && id === taskId)) return;
    const parent = plannerId ? parents.get(plannerId) : id;
    const repo = (plannerId && labels.get('planner:' + plannerId)) || (parent && labels.get('project:' + parent));
    const label = repo ? name + ' · ' + repo : name;
    if (search && !(label + ' ' + id).toLowerCase().includes(search)) return;
    count++;
    if (options.length < 100) {
      options.push({ target: { kind, id }, label, ownerName: plannerId && kind !== 'planner' ? planners.get(plannerId) : undefined });
    }
  };
  switch (kind) {
    case 'project':
      for (const entry of workspace.groups) if (entry.kind === 'project') visit(entry.id, entry.name);
      break;
    case 'planner':
      for (const entry of data.projects) visit(entry.id, entry.name, entry.id);
      break;
    case 'bucket':
      for (const entry of data.buckets) visit(entry.id, entry.name, entry.projectId);
      break;
    case 'task':
      for (const task of data.tasks) if (task.archivedAt === null) visit(task.id, task.title, task.projectId);
  }
  return { count, options };
}

export function taskConnections(data: PlannerDataV2, taskId: string): Array<{ link: SharedTaskLink; other: WorkspaceTarget; incoming: boolean }> {
  return workspaceOf(data).taskLinks.flatMap<{ link: SharedTaskLink; other: WorkspaceTarget; incoming: boolean }>((link) => {
    if (link.taskId === taskId) return [{ link, other: link.target, incoming: false }];
    if (link.target.kind === 'task' && link.target.id === taskId) return [{ link, other: { kind: 'task' as const, id: link.taskId }, incoming: true }];
    return [];
  });
}

export interface WorkspaceConnection { key: string; from: string; to: string; label: string }
export function visibleConnections(data: PlannerDataV2, children: readonly WorkspaceChild[]): WorkspaceConnection[] {
  const childScopes = children.map((child) => ({
    child,
    planners: child.kind === 'task' ? new Set<string>() : descendantPlannerIds(data, { kind: child.kind, id: child.id }),
  }));
  const endpoint = (target: WorkspaceTarget): string | null => {
    const direct = children.find((child) => child.kind === target.kind && child.id === target.id);
    if (direct) return direct.key;
    const plannerId = targetPlannerId(data, target);
    if (plannerId) return childScopes.find((scope) => scope.planners.has(plannerId))?.child.key ?? null;
    if (target.kind === 'project') return children.find((child) => child.kind === 'area'
      && data.workspace?.groups.find((entry) => entry.id === target.id)?.parentId === child.id)?.key ?? null;
    return null;
  };
  return workspaceOf(data).taskLinks.flatMap((link) => {
    const task = data.tasks.find((entry) => entry.id === link.taskId);
    if (!task || !isOpenTask(task)) return [];
    const from = endpoint({ kind: 'task', id: task.id });
    const to = endpoint(link.target);
    return from && to && from !== to
      ? [{ key: link.id, from, to, label: `${task.title} → @${targetName(data, link.target)}` }]
      : [];
  });
}
export { targetKey };
