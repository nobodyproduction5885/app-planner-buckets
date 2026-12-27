import { createInitialPlannerDataV2, type PlannerDataV2, type PlannerTaskV2 } from '../types/v2';

export function workspaceFixture(): PlannerDataV2 {
  const timestamp = '2026-01-01T00:00:00.000Z';
  const base = createInitialPlannerDataV2(timestamp);
  const task = (id: string, projectId: string, bucketId: string | null, completed = false, archivedAt: string | null = null): PlannerTaskV2 => ({
    id, projectId, bucketId, title: `Synthetic ${id}`, description: '', priority: 0, resourceTags: [],
    pinned: false, completed, archivedAt, createdAt: timestamp, updatedAt: timestamp,
  });
  return {
    ...base,
    projects: [
      { ...base.projects[0], id: 'planner-alpha', name: 'Alpha planner' },
      { ...base.projects[0], id: 'planner-beta', name: 'Beta planner', pinned: false },
    ],
    buckets: [
      { id: 'bucket-alpha', projectId: 'planner-alpha', name: 'Alpha queue', description: '', templateDefinitionId: null, priority: 0, pinned: false, createdAt: timestamp, updatedAt: timestamp },
      { id: 'bucket-beta', projectId: 'planner-beta', name: 'Beta queue', description: '', templateDefinitionId: null, priority: 0, pinned: false, createdAt: timestamp, updatedAt: timestamp },
    ],
    tasks: [
      task('task-alpha', 'planner-alpha', 'bucket-alpha'), task('task-beta', 'planner-beta', 'bucket-beta'),
      task('task-done', 'planner-beta', null, true), task('task-archived', 'planner-beta', null, true, timestamp),
    ],
    workspace: {
      version: 1,
      groups: [
        { id: 'area-work', kind: 'area', name: 'Work area', parentId: null },
        { id: 'project-alpha', kind: 'project', name: 'Alpha initiative', parentId: 'area-work' },
        { id: 'project-beta', kind: 'project', name: 'Beta initiative', parentId: 'area-work' },
      ],
      memberships: [{ plannerId: 'planner-alpha', projectId: 'project-alpha' }, { plannerId: 'planner-beta', projectId: 'project-beta' }],
      taskLinks: [
        { id: 'link-project', taskId: 'task-alpha', target: { kind: 'project', id: 'project-beta' } },
        { id: 'link-planner', taskId: 'task-alpha', target: { kind: 'planner', id: 'planner-beta' } },
      ],
      repositoryLabels: [{ kind: 'project', id: 'project-beta', label: 'synthetic/beta' }],
    },
  };
}
