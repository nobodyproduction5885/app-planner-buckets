import { describe, expect, it } from 'vitest';
import { createInitialPlannerDataV2, createResourceTag } from '../types/v2';
import { isValidPlannerDataV2 } from '../types/validators';
import { plannerReducerV2 } from '../state/plannerReducerV2';
import { workspaceFixture } from '../test/workspaceFixture';
import {
  parentRoute, routeTrail, targetName, tasksForRoute, searchTasksForRoute, rankOpenTasksForFocus, taskConnections, visibleConnections, workspaceChildren,
} from './workspaceSelectors';

describe('workspace hierarchy and shared canonical tasks', () => {
  it('accepts old v2 snapshots without implicitly adding hierarchy and rejects malformed extensions', () => {
    const legacy = createInitialPlannerDataV2();
    expect(isValidPlannerDataV2(legacy)).toBe(true);
    expect(legacy.workspace).toBeUndefined();
    const valid = workspaceFixture();
    expect(isValidPlannerDataV2(valid)).toBe(true);
    expect(isValidPlannerDataV2({ ...valid, workspace: { ...valid.workspace, version: 99 } })).toBe(false);
    expect(isValidPlannerDataV2({ ...valid, workspace: null })).toBe(false);
    const orphan = workspaceFixture();
    orphan.workspace!.memberships[0].projectId = 'missing';
    expect(isValidPlannerDataV2(orphan)).toBe(false);
    const cycle = workspaceFixture();
    cycle.workspace!.groups[0].parentId = 'project-alpha';
    expect(isValidPlannerDataV2(cycle)).toBe(false);
  });

  it('rejects duplicate entity IDs, duplicate links and self-task references', () => {
    const collision = workspaceFixture();
    collision.workspace!.groups[0].id = collision.tasks[0].id;
    expect(isValidPlannerDataV2(collision)).toBe(false);
    const duplicate = workspaceFixture();
    duplicate.workspace!.taskLinks.push({ ...duplicate.workspace!.taskLinks[0], id: 'different-link' });
    expect(isValidPlannerDataV2(duplicate)).toBe(false);
    const self = workspaceFixture();
    self.workspace!.taskLinks[0].target = { kind: 'task', id: 'task-alpha' };
    expect(isValidPlannerDataV2(self)).toBe(false);
  });

  it('traverses All, Area, Project and Planner with ungrouped fallback', () => {
    const data = workspaceFixture();
    expect(routeTrail(data, { kind: 'planner', id: 'planner-alpha' }).map((route) => route.kind)).toEqual(['all', 'area', 'project', 'planner']);
    expect(workspaceChildren(data, { kind: 'project', id: 'project-alpha' }).map((child) => child.id)).toEqual(['planner-alpha']);
    const ungrouped = plannerReducerV2(data, { type: 'WORKSPACE_ASSIGN_PLANNER', plannerId: 'planner-alpha', projectId: null });
    expect(parentRoute(ungrouped, { kind: 'planner', id: 'planner-alpha' })).toEqual({ kind: 'all' });
    expect(workspaceChildren(ungrouped, { kind: 'all' }).some((child) => child.id === 'planner-alpha')).toBe(true);
  });

  it('deduplicates shared open-task rollups and resolves live other-repository labels', () => {
    const data = workspaceFixture();
    expect(tasksForRoute(data, { kind: 'project', id: 'project-beta' }).map((task) => task.id)).toEqual(['task-alpha', 'task-beta']);
    expect(tasksForRoute(data, { kind: 'all' }).map((task) => task.id)).toEqual(['task-alpha', 'task-beta']);
    expect(tasksForRoute(data, { kind: 'planner', id: 'planner-beta' }, false).map((task) => task.id)).toEqual(['task-alpha', 'task-beta', 'task-done']);
    expect(targetName(data, { kind: 'planner', id: 'planner-beta' })).toBe('Beta planner · synthetic/beta');
    const renamed = plannerReducerV2(data, { type: 'WORKSPACE_UPDATE_GROUP', groupId: 'project-beta', name: 'Renamed initiative', parentId: 'area-work' });
    expect(targetName(renamed, { kind: 'project', id: 'project-beta' })).toBe('Renamed initiative · synthetic/beta');
    expect(renamed.tasks[0].title).toBe(data.tasks[0].title);
    const completed = plannerReducerV2(data, { type: 'TOGGLE_TASK', taskId: 'task-alpha', projectId: 'planner-alpha', updatedAt: '2026-01-02T00:00:00.000Z' });
    expect(tasksForRoute(completed, { kind: 'project', id: 'project-beta' }).map((task) => task.id)).toEqual(['task-beta']);
    expect(completed.tasks).toHaveLength(data.tasks.length);
  });

  it('finds canonical tasks across project links, owner buckets, notes and tags', () => {
    const data = workspaceFixture();
    data.tasks[0].description = 'Review the source issue before launch.';
    data.tasks[0].resourceTags = [createResourceTag('Finance')];
    const beta = { kind: 'project' as const, id: 'project-beta' };
    // Alpha is shared into Beta by two separate targets but remains one result.
    expect(searchTasksForRoute(data, beta, 'TASK-ALPHA', 'open').map((task) => task.id)).toEqual(['task-alpha']);
    expect(searchTasksForRoute(data, beta, 'alpha queue', 'open').map((task) => task.id)).toEqual(['task-alpha']);
    expect(searchTasksForRoute(data, beta, 'source launch', 'open').map((task) => task.id)).toEqual(['task-alpha']);
    expect(searchTasksForRoute(data, beta, 'FINANCE', 'open').map((task) => task.id)).toEqual(['task-alpha']);
    expect(searchTasksForRoute(data, { kind: 'project', id: 'project-alpha' }, 'task-beta', 'all')).toEqual([]);
  });

  it('browses open and completed tasks without exposing archived tasks or changing their owners', () => {
    const data = workspaceFixture();
    const route = { kind: 'all' as const };
    expect(searchTasksForRoute(data, route, '', 'open').map((task) => task.id)).toEqual(['task-alpha', 'task-beta']);
    expect(searchTasksForRoute(data, route, '', 'completed').map((task) => task.id)).toEqual(['task-done']);
    expect(searchTasksForRoute(data, route, '', 'all').map((task) => task.id)).toEqual(['task-alpha', 'task-beta', 'task-done']);
    expect(searchTasksForRoute(data, route, 'task-archived', 'all')).toEqual([]);
    expect(searchTasksForRoute(data, { kind: 'area', id: 'area-work' }, 'beta queue', 'open').map((task) => task.id)).toEqual(['task-beta']);
    expect(data.tasks).toHaveLength(4);
    expect(data.tasks[0].projectId).toBe('planner-alpha');
  });

  it('reviews unassigned canonical tasks across owners and shared references without duplicates', () => {
    const data = workspaceFixture();
    data.tasks[0].bucketId = null;
    data.tasks[1].bucketId = null;
    const beta = { kind: 'project' as const, id: 'project-beta' };
    expect(searchTasksForRoute(data, beta, '', 'open', true).map((task) => task.id)).toEqual([
      'task-alpha', 'task-beta',
    ]);
    expect(searchTasksForRoute(data, beta, 'task-alpha', 'open', true).map((task) => task.id)).toEqual(['task-alpha']);
    expect(searchTasksForRoute(data, { kind: 'all' }, '', 'completed', true).map((task) => task.id)).toEqual(['task-done']);
    expect(searchTasksForRoute(data, { kind: 'all' }, '', 'all', true).map((task) => task.id)).toEqual([
      'task-alpha', 'task-beta', 'task-done',
    ]);
    expect(searchTasksForRoute(data, beta, 'task-archived', 'all', true)).toEqual([]);
    expect(data.tasks).toHaveLength(4);
  });

  it('ranks open next actions by pin then priority without changing canonical task order or shared identity', () => {
    const data = workspaceFixture();
    data.tasks[0].priority = 3;
    data.tasks[1].pinned = true;
    const scoped = searchTasksForRoute(data, { kind: 'area', id: 'area-work' }, '', 'open');
    expect(scoped.map((task) => task.id)).toEqual(['task-alpha', 'task-beta']);
    expect(rankOpenTasksForFocus(scoped).map((task) => task.id)).toEqual(['task-beta', 'task-alpha']);
    expect(data.tasks.map((task) => task.id)).toEqual(['task-alpha', 'task-beta', 'task-done', 'task-archived']);
    expect(rankOpenTasksForFocus(data.tasks).map((task) => task.id)).toEqual(['task-beta', 'task-alpha']);
    data.tasks[0].pinned = true;
    expect(rankOpenTasksForFocus(scoped).map((task) => task.id)).toEqual(['task-alpha', 'task-beta']);
    data.tasks[1].priority = 3;
    expect(rankOpenTasksForFocus(scoped).map((task) => task.id)).toEqual(['task-alpha', 'task-beta']);
    expect(data.tasks[0].projectId).toBe('planner-alpha');
    expect(data.workspace?.taskLinks).toHaveLength(2);
  });

  it('keeps one task owner and connects visible child cards with named text equivalents', () => {
    const data = workspaceFixture();
    const children = workspaceChildren(data, { kind: 'area', id: 'area-work' });
    const connections = visibleConnections(data, children);
    expect(connections.length).toBe(2);
    expect(connections.every((line) => line.from === 'project:project-alpha' && line.to === 'project:project-beta')).toBe(true);
    expect(connections[0].label).toContain('@');
    const linked = plannerReducerV2(data, { type: 'WORKSPACE_LINK_TASK', id: 'task-to-task', taskId: 'task-alpha', target: { kind: 'task', id: 'task-beta' } });
    expect(taskConnections(linked, 'task-beta').some((entry) => entry.incoming && entry.other.id === 'task-alpha')).toBe(true);
    expect(linked.tasks).toBe(data.tasks);
  });

  it('prunes references on intentional deletion and ungroups without deleting descendant tasks', () => {
    const data = workspaceFixture();
    const deleted = plannerReducerV2(data, { type: 'DELETE_TASK', projectId: 'planner-alpha', taskId: 'task-alpha' });
    expect(deleted.workspace!.taskLinks).toHaveLength(0);
    expect(isValidPlannerDataV2(deleted)).toBe(true);
    const ungrouped = plannerReducerV2(data, { type: 'WORKSPACE_REMOVE_GROUP', groupId: 'project-beta' });
    expect(ungrouped.projects).toBe(data.projects);
    expect(ungrouped.tasks).toBe(data.tasks);
    expect(ungrouped.workspace!.memberships.some((entry) => entry.plannerId === 'planner-beta')).toBe(false);
    expect(isValidPlannerDataV2(ungrouped)).toBe(true);
    const deletedPlanner = plannerReducerV2(data, { type: 'DELETE_PROJECT', projectId: 'planner-beta' });
    expect(isValidPlannerDataV2(deletedPlanner)).toBe(true);
    expect(deletedPlanner.workspace!.taskLinks.some((entry) => entry.target.kind === 'planner')).toBe(false);
  });

  it('rejects invalid edits and leaves snapshots untouched', () => {
    const data = workspaceFixture();
    expect(plannerReducerV2(data, { type: 'WORKSPACE_LINK_TASK', id: 'bad', taskId: 'task-alpha', target: { kind: 'planner', id: 'missing' } })).toBe(data);
    expect(plannerReducerV2(data, { type: 'WORKSPACE_ASSIGN_PLANNER', plannerId: 'planner-alpha', projectId: 'area-work' })).toBe(data);
    expect(plannerReducerV2(data, { type: 'WORKSPACE_REPOSITORY_LABEL', kind: 'project', id: 'project-beta', label: 'https://invalid.example' })).toBe(data);
  });
});
