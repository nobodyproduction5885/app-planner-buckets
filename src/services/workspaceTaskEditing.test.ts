import { normalizeResourceTags } from '../types/migration';
import { rankOpenTasksForFocus } from './workspaceSelectors';
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { usePlannerHistory } from '../hooks/usePlannerHistory';
import { plannerReducerV2, type PlannerActionV2 } from '../state/plannerReducerV2';
import type { PlannerDataV2 } from '../types/v2';
import { workspaceFixture } from '../test/workspaceFixture';
import { taskEditVersion } from './workspaceTaskEditing';

const timestamp = '2026-01-02T00:00:00.000Z';

describe('workspace canonical owner transfer', () => {
  it('preserves task identity and links when moving the owner planner', () => {
    const initial = workspaceFixture();
    const task = initial.tasks[0];
    const completed = plannerReducerV2(initial, { type: 'TOGGLE_TASK',
      projectId: task.projectId, taskId: task.id, updatedAt: timestamp });
    const moved = plannerReducerV2(completed, { type: 'WORKSPACE_TRANSFER_TASK',
      taskId: task.id, expected: taskEditVersion(task), destinationPlannerId: 'planner-beta',
      destinationBucketId: 'bucket-beta', updatedAt: timestamp });
    expect(moved.tasks).toHaveLength(initial.tasks.length);
    expect(moved.tasks.find((entry) => entry.id === task.id)).toMatchObject({
      projectId: 'planner-beta', bucketId: 'bucket-beta', completed: true, title: task.title,
    });
    expect(moved.workspace?.taskLinks).toEqual(initial.workspace?.taskLinks);
    expect(completed.tasks.find((entry) => entry.id === task.id)?.projectId).toBe('planner-alpha');
  });

  it('rejects stale transfers, wrong buckets, unknown owners and archived tasks', () => {
    const initial = workspaceFixture(), task = initial.tasks[0];
    const action = { type: 'WORKSPACE_TRANSFER_TASK' as const, taskId: task.id,
      expected: taskEditVersion(task), destinationPlannerId: 'planner-beta',
      destinationBucketId: 'bucket-beta', updatedAt: timestamp };
    expect(plannerReducerV2(initial, { ...action, destinationPlannerId: 'missing' })).toBe(initial);
    expect(plannerReducerV2(initial, { ...action, destinationPlannerId: task.projectId })).toBe(initial);
    expect(plannerReducerV2(initial, { ...action, destinationBucketId: 'bucket-alpha' })).toBe(initial);
    expect(plannerReducerV2(initial, { ...action, destinationBucketId: 'missing' })).toBe(initial);
    const edited = plannerReducerV2(initial, { type: 'WORKSPACE_EDIT_TASK', taskId: task.id,
      expected: taskEditVersion(task),
      draft: { title: 'New title', description: '', bucketId: task.bucketId }, updatedAt: timestamp });
    expect(plannerReducerV2(edited, action)).toBe(edited);
    const archived = { ...initial, tasks: initial.tasks.map((entry) => entry.id === task.id
      ? { ...entry, archivedAt: timestamp } : entry) };
    expect(plannerReducerV2(archived, action)).toBe(archived);
    const deleted = plannerReducerV2(initial, { type: 'DELETE_TASK', projectId: task.projectId, taskId: task.id });
    expect(plannerReducerV2(deleted, action)).toBe(deleted);
  });

  it('moves ownership in one undoable and redoable history step', () => {
    const initial = workspaceFixture(), task = initial.tasks[0];
    const { result } = renderHook(() => usePlannerHistory<PlannerDataV2, PlannerActionV2>(initial, plannerReducerV2));
    act(() => result.current.dispatch({ type: 'WORKSPACE_TRANSFER_TASK', taskId: task.id,
      expected: taskEditVersion(task), destinationPlannerId: 'planner-beta',
      destinationBucketId: null, updatedAt: timestamp }));
    expect(result.current.state.tasks[0]).toMatchObject({ projectId: 'planner-beta', bucketId: null });
    expect(result.current.canUndo).toBe(true);
    act(() => result.current.undo());
    expect(result.current.state).toEqual(initial);
    expect(result.current.canRedo).toBe(true);
    act(() => result.current.redo());
    expect(result.current.state.tasks[0].projectId).toBe('planner-beta');
  });
});

describe('workspace same-owner bulk triage', () => {
  const fixtureWithInbox = () => {
    const data = workspaceFixture();
    data.tasks[0].bucketId = null;
    data.tasks[1].bucketId = null;
    data.tasks.push({ ...data.tasks[0], id: 'task-alpha-second', title: 'Second alpha task' });
    return data;
  };

  it('assigns two canonical inbox tasks in one Undo/Redo step without duplicating or moving their owners', () => {
    const original = fixtureWithInbox();
    const alpha = original.tasks.filter((task) => task.projectId === 'planner-alpha');
    const { result } = renderHook(() => usePlannerHistory<PlannerDataV2, PlannerActionV2>(original, plannerReducerV2));
    act(() => result.current.dispatch({
      type: 'WORKSPACE_ASSIGN_UNASSIGNED_TASKS', projectId: 'planner-alpha', bucketId: 'bucket-alpha',
      tasks: alpha.map((task) => ({ taskId: task.id, expected: taskEditVersion(task) })),
      updatedAt: timestamp,
    }));
    expect(result.current.state.tasks.filter((task) => task.projectId === 'planner-alpha').map((task) => task.bucketId))
      .toEqual(['bucket-alpha', 'bucket-alpha']);
    expect(result.current.state.tasks.find((task) => task.id === 'task-beta')?.bucketId).toBeNull();
    expect(result.current.state.tasks).toHaveLength(original.tasks.length);
    expect(result.current.state.workspace?.taskLinks).toEqual(original.workspace?.taskLinks);
    expect(result.current.canUndo).toBe(true);
    act(() => result.current.undo());
    expect(result.current.state).toEqual(original);
    expect(result.current.canUndo).toBe(false);
    expect(result.current.canRedo).toBe(true);
    act(() => result.current.redo());
    expect(result.current.state.tasks.find((task) => task.id === 'task-alpha-second')?.bucketId).toBe('bucket-alpha');
  });

  it('rejects the entire selection for stale, missing, mixed-owner, assigned, completed or invalid inputs', () => {
    const original = fixtureWithInbox();
    const alpha = original.tasks[0], second = original.tasks.find((task) => task.id === 'task-alpha-second')!;
    const items = [alpha, second].map((task) => ({ taskId: task.id, expected: taskEditVersion(task) }));
    const base = {
      type: 'WORKSPACE_ASSIGN_UNASSIGNED_TASKS' as const, projectId: 'planner-alpha',
      bucketId: 'bucket-alpha', tasks: items, updatedAt: timestamp,
    };
    expect(plannerReducerV2(original, { ...base, tasks: [] })).toBe(original);
    expect(plannerReducerV2(original, { ...base, tasks: [items[0], items[0]] })).toBe(original);
    expect(plannerReducerV2(original, { ...base, bucketId: 'bucket-beta' })).toBe(original);
    expect(plannerReducerV2(original, { ...base, projectId: 'missing-planner' })).toBe(original);
    expect(plannerReducerV2(original, { ...base, tasks: [...items, {
      taskId: 'task-beta', expected: taskEditVersion(original.tasks[1]),
    }] })).toBe(original);
    expect(plannerReducerV2(original, { ...base, tasks: [...items, {
      taskId: 'not-a-task', expected: taskEditVersion(alpha),
    }] })).toBe(original);
    expect(plannerReducerV2(original, { ...base, tasks: [{ ...items[0], expected: {
      ...items[0].expected, title: 'Stale title',
    } }, items[1]] })).toBe(original);
    const modifiedStates: PlannerDataV2[] = [
      { ...original, tasks: original.tasks.map((task) => task.id === second.id
        ? { ...task, completed: true } : task) },
      { ...original, tasks: original.tasks.map((task) => task.id === second.id
        ? { ...task, archivedAt: timestamp } : task) },
      { ...original, tasks: original.tasks.map((task) => task.id === second.id
        ? { ...task, bucketId: 'bucket-alpha' } : task) },
    ];
    for (const modified of modifiedStates) {
      expect(plannerReducerV2(modified, base)).toBe(modified);
    }
    expect(plannerReducerV2(original, { ...base, tasks: Array.from({ length: 101 }, (_, index) => ({
      taskId: 'task-' + index, expected: taskEditVersion(alpha),
    })) })).toBe(original);
    expect(original.tasks.every((task) => task.projectId !== 'planner-alpha' || task.bucketId === null)).toBe(true);
  });
});

describe('workspace task edit compare-and-apply', () => {
  it('does not overwrite a task changed since the editor snapshot', () => {
    const initial = workspaceFixture(); const task = initial.tasks[0];
    const changed = plannerReducerV2(initial, { type: 'UPDATE_TASK', projectId: task.projectId, taskId: task.id,
      draft: { title: 'New canonical title', description: task.description, bucketId: task.bucketId }, updatedAt: timestamp });
    const staleEdit: PlannerActionV2 = { type: 'WORKSPACE_EDIT_TASK', taskId: task.id, expected: taskEditVersion(task),
      draft: { title: 'Old editor draft', description: '', bucketId: task.bucketId }, updatedAt: timestamp };
    expect(plannerReducerV2(changed, staleEdit)).toBe(changed);
    const deleted = plannerReducerV2(initial, { type: 'DELETE_TASK', projectId: task.projectId, taskId: task.id });
    expect(plannerReducerV2(deleted, staleEdit)).toBe(deleted);
  });

  it('retains completion and references while editing only the requested task fields', () => {
    const initial = workspaceFixture(); const task = initial.tasks[0];
    const completed = plannerReducerV2(initial, { type: 'TOGGLE_TASK', projectId: task.projectId, taskId: task.id, updatedAt: timestamp });
    const edited = plannerReducerV2(completed, { type: 'WORKSPACE_EDIT_TASK', taskId: task.id, expected: taskEditVersion(task),
      draft: { title: 'Reviewed task', description: 'Reviewed description', bucketId: null }, updatedAt: timestamp });
    expect(edited.tasks[0]).toMatchObject({ id: task.id, title: 'Reviewed task', completed: true, bucketId: null });
    expect(edited.workspace?.taskLinks).toEqual(initial.workspace?.taskLinks);
    expect(edited.tasks).toHaveLength(initial.tasks.length);
  });

  it('rejects another planner bucket and records one history step for a valid edit', () => {
    const initial = workspaceFixture(); const task = initial.tasks[0];
    const action: PlannerActionV2 = { type: 'WORKSPACE_EDIT_TASK', taskId: task.id, expected: taskEditVersion(task),
      draft: { title: 'Reviewed task', description: '', bucketId: 'bucket-beta' }, updatedAt: timestamp };
    expect(plannerReducerV2(initial, action)).toBe(initial);
    const { result } = renderHook(() => usePlannerHistory<PlannerDataV2, PlannerActionV2>(initial, plannerReducerV2));
    act(() => result.current.dispatch({ ...action, draft: { ...action.draft, bucketId: task.bucketId } }));
    expect(result.current.state.tasks[0].title).toBe('Reviewed task');
    act(() => result.current.undo());
    expect(result.current.state).toEqual(initial);
    expect(result.current.canUndo).toBe(false);
  });
});

it('ranks by edited priority, rejects stale edits and undoes planning changes in one step', () => {
  const data = workspaceFixture();
  const task = data.tasks[1];
  const action: PlannerActionV2 = { type: 'WORKSPACE_EDIT_TASK', taskId: task.id,
    expected: taskEditVersion(task), updatedAt: timestamp,
    draft: { title: task.title, description: task.description, bucketId: task.bucketId,
      priority: 3, resourceTags: normalizeResourceTags(['notes']) } };
  const { result } = renderHook(() => usePlannerHistory<PlannerDataV2, PlannerActionV2>(data, plannerReducerV2));
  act(() => result.current.dispatch(action));
  const updated = result.current.state;
  expect(rankOpenTasksForFocus(updated.tasks)[0].id).toBe(task.id);
  expect(updated.tasks[1].resourceTags).toEqual(['notes']);
  expect(updated.workspace).toEqual(data.workspace);
  for (const expected of [action.expected, { ...action.expected, priority: 3 as const }]) {
    expect(plannerReducerV2(updated, { ...action, expected, draft: { ...action.draft, title: 'Stale' } })).toBe(updated);
  }
  act(() => result.current.undo());
  expect(result.current.state).toEqual(data);
  act(() => result.current.redo());
  expect(result.current.state).toEqual(updated);
});
