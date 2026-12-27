export type WorkspaceGroupKind = 'area' | 'project';
export type WorkspaceTargetKind = 'project' | 'planner' | 'bucket' | 'task';

export interface WorkspaceGroup {
  id: string;
  kind: WorkspaceGroupKind;
  name: string;
  /** Areas have no parent. Projects may be ungrouped or belong to an area. */
  parentId: string | null;
}

export interface PlannerMembership {
  /** Refers to an existing schema-v2 Project, displayed as a Planner. */
  plannerId: string;
  projectId: string;
}

export interface WorkspaceTarget {
  kind: WorkspaceTargetKind;
  id: string;
}

export interface SharedTaskLink {
  id: string;
  /** One canonical task. A link never duplicates or transfers ownership. */
  taskId: string;
  target: WorkspaceTarget;
}

export interface WorkspaceRepositoryLabel {
  kind: 'project' | 'planner';
  id: string;
  /** Optional user-entered owner/repo label, not verified or synchronized. */
  label: string;
}

/** Optional versioned extension in the existing full planner snapshot. */
export interface WorkspaceHierarchyV1 {
  version: 1;
  groups: WorkspaceGroup[];
  memberships: PlannerMembership[];
  taskLinks: SharedTaskLink[];
  repositoryLabels: WorkspaceRepositoryLabel[];
}

export type WorkspaceRoute =
  | { kind: 'all' }
  | { kind: 'area'; id: string }
  | { kind: 'project'; id: string }
  | { kind: 'planner'; id: string };

export const createEmptyWorkspace = (): WorkspaceHierarchyV1 => ({
  version: 1, groups: [], memberships: [], taskLinks: [], repositoryLabels: [],
});
