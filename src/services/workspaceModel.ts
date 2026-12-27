import type { PlannerDataV2 } from '../types/v2';
import { createEmptyWorkspace, type WorkspaceHierarchyV1, type WorkspaceTarget } from '../types/workspace';

const record = (value: unknown): value is Record<string, unknown> => (
  value !== null && typeof value === 'object' && !Array.isArray(value)
);
const exact = (value: Record<string, unknown>, keys: readonly string[]) => (
  Object.keys(value).length === keys.length && keys.every((key) => Object.prototype.hasOwnProperty.call(value, key))
);
const identifier = (value: unknown): value is string => (
  typeof value === 'string' && value.length > 0 && value.length <= 200 && value === value.trim() && !/[\u0000-\u001f]/.test(value)
);
export const validWorkspaceName = (value: unknown): value is string => (
  typeof value === 'string' && value.length > 0 && value.length <= 120 && value === value.trim() && !/[\u0000-\u001f]/.test(value)
);
export const validRepositoryLabel = (value: unknown): value is string => (
  typeof value === 'string' && value.length <= 160 && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(value)
);
export const workspaceOf = (data: PlannerDataV2): WorkspaceHierarchyV1 => data.workspace ?? createEmptyWorkspace();
export const targetKey = (target: WorkspaceTarget): string => `${target.kind}:${target.id}`;

export function workspaceTargetExists(data: PlannerDataV2, target: WorkspaceTarget): boolean {
  switch (target.kind) {
    case 'project': return Boolean(data.workspace?.groups.some((group) => group.id === target.id && group.kind === 'project'));
    case 'planner': return data.projects.some((planner) => planner.id === target.id);
    case 'bucket': return data.buckets.some((bucket) => bucket.id === target.id);
    case 'task': return data.tasks.some((task) => task.id === target.id);
    default: return false;
  }
}

/** Strict optional-extension validation. Does not repair incoming snapshots. */
export function isValidWorkspace(value: unknown, data: PlannerDataV2): value is WorkspaceHierarchyV1 {
  if (!record(value) || !exact(value, ['version', 'groups', 'memberships', 'taskLinks', 'repositoryLabels'])) return false;
  if (value.version !== 1 || !Array.isArray(value.groups) || !Array.isArray(value.memberships)
    || !Array.isArray(value.taskLinks) || !Array.isArray(value.repositoryLabels)) return false;
  if (value.groups.length > 5000 || value.memberships.length > data.projects.length
    || value.taskLinks.length > 20000 || value.repositoryLabels.length > data.projects.length + value.groups.length) return false;

  const ids = new Set([
    ...data.projects.map((entry) => entry.id), ...data.buckets.map((entry) => entry.id),
    ...data.tasks.map((entry) => entry.id), ...data.templates.map((entry) => entry.id),
    ...data.templateDefinitions.map((entry) => entry.id),
  ]);
  const groups = new Map<string, { kind: 'area' | 'project'; parentId: string | null }>();
  for (const group of value.groups) {
    if (!record(group) || !exact(group, ['id', 'kind', 'name', 'parentId'])
      || !identifier(group.id) || !validWorkspaceName(group.name)
      || (group.kind !== 'area' && group.kind !== 'project')
      || (group.parentId !== null && !identifier(group.parentId)) || ids.has(group.id)) return false;
    ids.add(group.id);
    groups.set(group.id, { kind: group.kind, parentId: group.parentId });
  }
  for (const group of groups.values()) {
    if (group.kind === 'area' && group.parentId !== null) return false;
    if (group.kind === 'project' && group.parentId !== null && groups.get(group.parentId)?.kind !== 'area') return false;
  }
  const planners = new Set(data.projects.map((entry) => entry.id));
  const members = new Set<string>();
  for (const member of value.memberships) {
    if (!record(member) || !exact(member, ['plannerId', 'projectId']) || !identifier(member.plannerId)
      || !identifier(member.projectId) || !planners.has(member.plannerId)
      || groups.get(member.projectId)?.kind !== 'project' || members.has(member.plannerId)) return false;
    members.add(member.plannerId);
  }
  const tasks = new Set(data.tasks.map((entry) => entry.id));
  const buckets = new Set(data.buckets.map((entry) => entry.id));
  const exists = (target: Record<string, unknown>): boolean => {
    if (!exact(target, ['kind', 'id']) || !identifier(target.id)) return false;
    switch (target.kind) {
      case 'project': return groups.get(target.id)?.kind === 'project';
      case 'planner': return planners.has(target.id);
      case 'bucket': return buckets.has(target.id);
      case 'task': return tasks.has(target.id);
      default: return false;
    }
  };
  const linkPairs = new Set<string>();
  for (const link of value.taskLinks) {
    if (!record(link) || !exact(link, ['id', 'taskId', 'target']) || !identifier(link.id)
      || !identifier(link.taskId) || !tasks.has(link.taskId) || ids.has(link.id)
      || !record(link.target) || !exists(link.target)
      || (link.target.kind === 'task' && link.target.id === link.taskId)) return false;
    const pair = JSON.stringify([link.taskId, link.target.kind, link.target.id]);
    if (linkPairs.has(pair)) return false;
    linkPairs.add(pair);
    ids.add(link.id);
  }
  const labeled = new Set<string>();
  for (const binding of value.repositoryLabels) {
    if (!record(binding) || !exact(binding, ['kind', 'id', 'label']) || !identifier(binding.id)
      || !validRepositoryLabel(binding.label)
      || (binding.kind !== 'project' && binding.kind !== 'planner')) return false;
    if (binding.kind === 'planner' ? !planners.has(binding.id) : groups.get(binding.id)?.kind !== 'project') return false;
    const key = `${binding.kind}:${binding.id}`;
    if (labeled.has(key)) return false;
    labeled.add(key);
  }
  return true;
}

/** Cleanup only after an intentional local domain mutation, never while importing. */
export function reconcileWorkspace(data: PlannerDataV2): PlannerDataV2 {
  if (!data.workspace) return data;
  const workspace = data.workspace;
  const plannerIds = new Set(data.projects.map((entry) => entry.id));
  const taskIds = new Set(data.tasks.map((entry) => entry.id));
  const groups = new Set(workspace.groups.filter((entry) => entry.kind === 'project').map((entry) => entry.id));
  const memberships = workspace.memberships.filter((entry) => plannerIds.has(entry.plannerId) && groups.has(entry.projectId));
  const taskLinks = workspace.taskLinks.filter((entry) => taskIds.has(entry.taskId) && workspaceTargetExists(data, entry.target));
  const repositoryLabels = workspace.repositoryLabels.filter((entry) => (
    entry.kind === 'planner' ? plannerIds.has(entry.id) : groups.has(entry.id)
  ));
  if (memberships.length === workspace.memberships.length && taskLinks.length === workspace.taskLinks.length
    && repositoryLabels.length === workspace.repositoryLabels.length) return data;
  return { ...data, workspace: { ...workspace, memberships, taskLinks, repositoryLabels } };
}
