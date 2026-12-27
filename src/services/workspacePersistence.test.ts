import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { usePlannerHistory } from '../hooks/usePlannerHistory';
import { plannerReducerV2, type PlannerActionV2 } from '../state/plannerReducerV2';
import { workspaceFixture } from '../test/workspaceFixture';
import { createInitialPlannerDataV2, type PlannerDataV2 } from '../types/v2';
import { buildRawPlannerDataExport, buildProjectExchangeEnvelope } from './plannerExport';
import { coercePlannerDataToV2 } from './plannerImport';
import { importPlannerProject, parsePlannerProjectImport } from './plannerProjectImport';
import { loadPlannerDataV2FromLocalStorage, savePlannerDataV2ToLocalStorage } from './plannerPersistence';
import { registerPlannerStorageRuntimeBridge, resetPlannerStorageRuntimeBridgeForTests } from '../storage/plannerStorageBridge';

describe('workspace persistence, exchange and one history owner', () => {
  beforeEach(() => { localStorage.clear(); resetPlannerStorageRuntimeBridgeForTests(); });

  it('round trips full hierarchy and shared links through JSON and browser storage', async () => {
    const fixture = workspaceFixture();
    const full = buildRawPlannerDataExport(fixture, { kind: 'all' });
    expect(full.workspace).toEqual(fixture.workspace);
    expect(full.workspace).not.toBe(fixture.workspace);
    const parsed = coercePlannerDataToV2(JSON.parse(JSON.stringify(full)));
    expect(parsed.data.workspace).toEqual(fixture.workspace);
    await savePlannerDataV2ToLocalStorage(parsed.data);
    expect(loadPlannerDataV2FromLocalStorage().data.workspace).toEqual(fixture.workspace);
  });

  it('forwards the complete validated extension to the existing native save target', async () => {
    const fixture = workspaceFixture();
    const save = vi.fn(async (_data: PlannerDataV2) => undefined);
    registerPlannerStorageRuntimeBridge({ mode: 'desktop-file', getStatus: () => ({ writable: true, phase: 'idle' }), save }, fixture, null);
    await savePlannerDataV2ToLocalStorage(fixture);
    expect(save).toHaveBeenCalledOnce();
    expect(save.mock.calls[0][0].workspace).toEqual(fixture.workspace);
    expect(localStorage.getItem('planner-buckets:data:v2')).toBeNull();
  });

  it('keeps scoped exchange separate and preserves destination workspace on single-planner import', () => {
    const fixture = workspaceFixture();
    const envelope = buildProjectExchangeEnvelope(fixture, 'planner-alpha', '2026-01-02T00:00:00.000Z');
    expect(envelope.data.workspace).toBeUndefined();
    const incoming = createInitialPlannerDataV2('2026-01-02T00:00:00.000Z');
    incoming.projects[0].id = 'incoming-planner';
    incoming.projects[0].name = 'Incoming planner';
    let sequence = 0;
    const result = importPlannerProject(fixture, parsePlannerProjectImport(incoming), {
      destination: { kind: 'new' }, importedAt: '2026-01-03T00:00:00.000Z',
      // The first candidate deliberately collides with an existing workspace group.
      createUniqueId: () => sequence++ === 0 ? 'project-alpha' : `imported-${sequence}`,
    });
    expect(result.data.workspace).toEqual(fixture.workspace);
    expect(result.activationProjectId).not.toBe('project-alpha');
    expect(result.data.workspace!.memberships.some((entry) => entry.plannerId === result.activationProjectId)).toBe(false);
  });

  it('uses a single undo/redo transaction for grouping and restores whole-workspace snapshots', () => {
    const fixture = workspaceFixture();
    const { result } = renderHook(() => usePlannerHistory<PlannerDataV2, PlannerActionV2>(fixture, plannerReducerV2));
    act(() => result.current.dispatch({ type: 'WORKSPACE_REMOVE_GROUP', groupId: 'project-beta' }));
    expect(result.current.state.workspace!.groups.some((entry) => entry.id === 'project-beta')).toBe(false);
    expect(result.current.state.tasks).toEqual(fixture.tasks);
    act(() => result.current.undo());
    expect(result.current.state).toEqual(fixture);
    act(() => result.current.redo());
    expect(result.current.state.workspace!.groups.some((entry) => entry.id === 'project-beta')).toBe(false);
    const oldBackup = createInitialPlannerDataV2();
    act(() => result.current.dispatch({ type: 'REPLACE_DATA', data: oldBackup }));
    expect(result.current.state.workspace).toBeUndefined();
    act(() => result.current.undo());
    expect(result.current.state.workspace).toBeDefined();
  });
});
