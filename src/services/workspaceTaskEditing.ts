import type { PlannerTaskV2 } from '../types/v2';

/** Only editable fields participate: completion/link changes do not discard a draft. */
export type WorkspaceTaskEditVersion = Pick<PlannerTaskV2, 'projectId' | 'title' | 'description' | 'bucketId'>;

export const taskEditVersion = (task: WorkspaceTaskEditVersion): WorkspaceTaskEditVersion => ({
  projectId: task.projectId, title: task.title, description: task.description, bucketId: task.bucketId,
});

export const sameTaskEditVersion = (
  left: WorkspaceTaskEditVersion,
  right: WorkspaceTaskEditVersion,
): boolean => left.projectId === right.projectId && left.title === right.title
  && left.description === right.description && left.bucketId === right.bucketId;
