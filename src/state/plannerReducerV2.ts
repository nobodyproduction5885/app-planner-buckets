import type { TaskDraft } from '../types';
import type { PlannerDataV2, Project } from '../types/v2';
import type { WorkspaceGroup, WorkspaceHierarchyV1, WorkspaceTarget } from '../types/workspace';
import { isValidPlannerDataV2, validatePlannerDataV2Integrity } from '../types/validators';
import { plannerReducerV2 as reduceCore, hasPlannerDataV2Id as coreHasId, type PlannerActionV2 as CoreAction } from './plannerReducerV2Core';
import { reconcileWorkspace, targetKey, validRepositoryLabel, workspaceOf } from '../services/workspaceModel';
import { sameTaskEditVersion, type WorkspaceTaskEditVersion } from '../services/workspaceTaskEditing';

export type WorkspaceAction =
  | { type: 'WORKSPACE_ADD_GROUP'; group: WorkspaceGroup }
  | { type: 'WORKSPACE_UPDATE_GROUP'; groupId: string; name: string; parentId: string | null }
  | { type: 'WORKSPACE_REMOVE_GROUP'; groupId: string }
  | { type: 'WORKSPACE_ASSIGN_PLANNER'; plannerId: string; projectId: string | null }
  | { type: 'WORKSPACE_CREATE_PLANNER'; planner: Project; projectId: string | null }
  | { type: 'WORKSPACE_LINK_TASK'; id: string; taskId: string; target: WorkspaceTarget }
  | { type: 'WORKSPACE_UNLINK_TASK'; linkId: string }
  | { type: 'WORKSPACE_REPOSITORY_LABEL'; kind: 'project' | 'planner'; id: string; label: string }
  | { type: 'WORKSPACE_EDIT_TASK'; taskId: string; expected: WorkspaceTaskEditVersion; draft: TaskDraft; updatedAt: string }
  | { type: 'WORKSPACE_TRANSFER_TASK'; taskId: string; expected: WorkspaceTaskEditVersion;
      destinationPlannerId: string; destinationBucketId: string | null; updatedAt: string }
  | { type: 'WORKSPACE_ASSIGN_UNASSIGNED_TASKS'; projectId: string; bucketId: string;
      tasks: readonly { taskId: string; expected: WorkspaceTaskEditVersion }[]; updatedAt: string };

export type PlannerActionV2 = CoreAction | WorkspaceAction;

export const hasPlannerDataV2Id = (data: PlannerDataV2, id: string): boolean => (
  coreHasId(data, id) || Boolean(data.workspace?.groups.some((entry) => entry.id === id))
    || Boolean(data.workspace?.taskLinks.some((entry) => entry.id === id))
);

function commitWorkspace(state: PlannerDataV2, workspace: WorkspaceHierarchyV1, base = state): PlannerDataV2 {
  const candidate = reconcileWorkspace({ ...base, workspace });
  if (!isValidPlannerDataV2(candidate)) return state;
  if (base === state && JSON.stringify(state.workspace) === JSON.stringify(candidate.workspace)) return state;
  return candidate;
}

/** One history transaction for hierarchy, links and their canonical task mutations. */
export function plannerReducerV2(state: PlannerDataV2, action: PlannerActionV2): PlannerDataV2 {
  const workspace = workspaceOf(state);
  switch (action.type) {
    case 'WORKSPACE_ADD_GROUP':
      if (hasPlannerDataV2Id(state, action.group.id)) return state;
      return commitWorkspace(state, { ...workspace, groups: [...workspace.groups, action.group] });
    case 'WORKSPACE_UPDATE_GROUP': {
      const group = workspace.groups.find((entry) => entry.id === action.groupId);
      if (!group) return state;
      return commitWorkspace(state, { ...workspace, groups: workspace.groups.map((entry) => entry.id === action.groupId
        ? { ...entry, name: action.name.trim(), parentId: action.parentId } : entry) });
    }
    case 'WORKSPACE_REMOVE_GROUP': {
      if (!workspace.groups.some((entry) => entry.id === action.groupId)) return state;
      // Ungroup, never delete descendant planners, buckets or tasks.
      return commitWorkspace(state, {
        ...workspace,
        groups: workspace.groups.filter((entry) => entry.id !== action.groupId)
          .map((entry) => entry.parentId === action.groupId ? { ...entry, parentId: null } : entry),
        memberships: workspace.memberships.filter((entry) => entry.projectId !== action.groupId),
        taskLinks: workspace.taskLinks.filter((entry) => !(entry.target.kind === 'project' && entry.target.id === action.groupId)),
        repositoryLabels: workspace.repositoryLabels.filter((entry) => !(entry.kind === 'project' && entry.id === action.groupId)),
      });
    }
    case 'WORKSPACE_ASSIGN_PLANNER': {
      if (!state.projects.some((entry) => entry.id === action.plannerId)) return state;
      if (action.projectId !== null && !workspace.groups.some((entry) => entry.kind === 'project' && entry.id === action.projectId)) return state;
      const memberships = workspace.memberships.filter((entry) => entry.plannerId !== action.plannerId);
      if (action.projectId !== null) memberships.push({ plannerId: action.plannerId, projectId: action.projectId });
      return commitWorkspace(state, { ...workspace, memberships });
    }
    case 'WORKSPACE_CREATE_PLANNER': {
      if (hasPlannerDataV2Id(state, action.planner.id)) return state;
      if (action.projectId !== null && !workspace.groups.some((entry) => entry.kind === 'project' && entry.id === action.projectId)) return state;
      const next = reduceCore(state, { type: 'ADD_PROJECT', project: action.planner });
      if (next === state) return state;
      return commitWorkspace(state, {
        ...workspace,
        memberships: action.projectId === null ? workspace.memberships
          : [...workspace.memberships, { plannerId: action.planner.id, projectId: action.projectId }],
      }, next);
    }
    case 'WORKSPACE_LINK_TASK': {
      if (hasPlannerDataV2Id(state, action.id)) return state;
      if (workspace.taskLinks.some((entry) => entry.taskId === action.taskId && targetKey(entry.target) === targetKey(action.target))) return state;
      const next = { ...workspace, taskLinks: [...workspace.taskLinks, { id: action.id, taskId: action.taskId, target: action.target }] };
      const candidate = { ...state, workspace: next };
      return isValidPlannerDataV2(candidate) ? candidate : state;
    }
    case 'WORKSPACE_UNLINK_TASK':
      if (!workspace.taskLinks.some((entry) => entry.id === action.linkId)) return state;
      return commitWorkspace(state, { ...workspace, taskLinks: workspace.taskLinks.filter((entry) => entry.id !== action.linkId) });
    case 'WORKSPACE_REPOSITORY_LABEL': {
      const label = action.label.trim();
      if (label && !validRepositoryLabel(label)) return state;
      if (action.kind === 'planner'
        ? !state.projects.some((entry) => entry.id === action.id)
        : !workspace.groups.some((entry) => entry.kind === 'project' && entry.id === action.id)) return state;
      const repositoryLabels = workspace.repositoryLabels.filter((entry) => !(entry.kind === action.kind && entry.id === action.id));
      if (label) repositoryLabels.push({ kind: action.kind, id: action.id, label });
      return commitWorkspace(state, { ...workspace, repositoryLabels });
    }
    case 'WORKSPACE_ASSIGN_UNASSIGNED_TASKS': {
      // A batch is all-or-nothing: one canonical owner, live unassigned tasks,
      // exact edit baselines, bounded distinct IDs, and one history entry.
      const entries = action.tasks;
      if (!entries.length || entries.length > 100 || new Set(entries.map((entry) => entry.taskId)).size !== entries.length
        || !state.projects.some((project) => project.id === action.projectId)
        || !state.buckets.some((bucket) => bucket.id === action.bucketId && bucket.projectId === action.projectId)) {
        return state;
      }
      const tasksById = new Map(state.tasks.map((task) => [task.id, task]));
      if (!entries.every(({ taskId, expected }) => {
        const task = tasksById.get(taskId);
        return Boolean(task && task.projectId === action.projectId
          && task.bucketId === null && !task.completed && task.archivedAt === null
          && sameTaskEditVersion(task, expected));
      })) return state;
      const selectedIds = new Set(entries.map((entry) => entry.taskId));
      const next: PlannerDataV2 = { ...state, tasks: state.tasks.map((task) => selectedIds.has(task.id)
        ? { ...task, bucketId: action.bucketId, updatedAt: action.updatedAt } : task) };
      return isValidPlannerDataV2(next) ? next : state;
    }
    case 'WORKSPACE_TRANSFER_TASK': {
      const task = state.tasks.find((entry) => entry.id === action.taskId);
      // Reparent only the canonical task. Explicit references and the task ID survive.
      // Stale editor drafts cannot silently relocate ownership.
      if (!task || task.archivedAt !== null || !sameTaskEditVersion(task, action.expected)
        || task.projectId === action.destinationPlannerId
        || !state.projects.some((entry) => entry.id === action.destinationPlannerId)) return state;
      if (action.destinationBucketId !== null
        && !state.buckets.some((bucket) => bucket.id === action.destinationBucketId
          && bucket.projectId === action.destinationPlannerId)) return state;
      const candidate: PlannerDataV2 = { ...state, tasks: state.tasks.map((entry) => entry.id === task.id
        ? { ...entry, projectId: action.destinationPlannerId, bucketId: action.destinationBucketId, updatedAt: action.updatedAt }
        : entry) };
      return isValidPlannerDataV2(candidate) ? candidate : state;
    }
    case 'WORKSPACE_EDIT_TASK': {
      const task = state.tasks.find((entry) => entry.id === action.taskId);
      // Compare inside the history reducer, not just in the rendered form.
      // Stale/deleted tasks must never be overwritten by an old dialog draft.
      if (!task || !sameTaskEditVersion(task, action.expected) || !action.draft.title.trim()) return state;
      if (action.draft.bucketId !== null && !state.buckets.some((bucket) => bucket.id === action.draft.bucketId && bucket.projectId === task.projectId)) return state;
      const next = reduceCore(state, { type: 'UPDATE_TASK', taskId: task.id, projectId: task.projectId,
        draft: action.draft, updatedAt: action.updatedAt });
      return next === state || isValidPlannerDataV2(next) ? next : state;
    }
    case 'REPLACE_DATA':
      // Restore is deliberate replacement, including removal of metadata absent from an old backup.
      validatePlannerDataV2Integrity(action.data);
      return reduceCore(state, action);
    default: {
      const next = reduceCore(state, action);
      if (next === state || !next.workspace) return next;
      const reconciled = reconcileWorkspace(next);
      return isValidPlannerDataV2(reconciled) ? reconciled : state;
    }
  }
}
