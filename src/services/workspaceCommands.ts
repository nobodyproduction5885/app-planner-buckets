import { createId } from '../storage/plannerStorage';
import { hasPlannerDataV2Id } from '../state/plannerReducerV2';
import type { PlannerDataV2, Project, BucketV2, PlannerTaskV2 } from '../types/v2';

export function newWorkspaceId(data: PlannerDataV2): string {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const id = `workspace-${createId()}`;
    if (!hasPlannerDataV2Id(data, id)) return id;
  }
  throw new Error('Could not allocate a unique workspace ID.');
}
export function makePlanner(data: PlannerDataV2, name: string, timestamp: string): Project {
  return { id: newWorkspaceId(data), name: name.trim(), description: '', priority: 0, pinned: false, createdAt: timestamp, updatedAt: timestamp };
}
export function makeBucket(data: PlannerDataV2, plannerId: string, name: string, timestamp: string): BucketV2 {
  return { id: newWorkspaceId(data), projectId: plannerId, name: name.trim(), description: '', templateDefinitionId: null,
    priority: 0, pinned: false, createdAt: timestamp, updatedAt: timestamp };
}
export function makeTask(data: PlannerDataV2, plannerId: string, bucketId: string | null, title: string, timestamp: string): PlannerTaskV2 {
  return { id: newWorkspaceId(data), projectId: plannerId, bucketId, title: title.trim(), description: '', priority: 0,
    resourceTags: [], pinned: false, completed: false, archivedAt: null, createdAt: timestamp, updatedAt: timestamp };
}
