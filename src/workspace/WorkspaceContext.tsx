import { createContext, useContext, useLayoutEffect } from 'react';
import type { PlannerDataV2 } from '../types/v2';
import { plannerReducerV2, type PlannerActionV2 } from '../state/plannerReducerV2';
import type { RuntimeStorageStatus } from '../storage/plannerStorageBridge';
import type { WorkspaceRoute } from '../types/workspace';

export interface WorkspaceHistory {
  data: PlannerDataV2;
  dispatch: (action: PlannerActionV2) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
}
export interface WorkspacePublishers {
  history: (value: WorkspaceHistory) => void;
  selection: (plannerId: string, select: (id: string) => void) => void;
  suspended: (value: boolean) => void;
  status: (value: RuntimeStorageStatus) => void;
}
export interface WorkspaceView {
  history: WorkspaceHistory | null;
  activePlannerId: string;
  route: WorkspaceRoute;
  blocked: boolean;
  blockedReason: string | null;
  /** Observation from the existing persistence owner, never a second save queue. */
  storageStatus: RuntimeStorageStatus | null;
  dispatch: (action: PlannerActionV2) => void;
  undo: () => void;
  redo: () => void;
  navigate: (route: WorkspaceRoute) => void;
  openPlanner: (id: string) => void;
  openTask: (id: string) => void;
  expand: () => void;
}

// Stable publishing context is separate from view state; there is one planner store.
export const WorkspacePublishContext = createContext<WorkspacePublishers | null>(null);
export const WorkspaceViewContext = createContext<WorkspaceView | null>(null);
export const useWorkspaceView = () => useContext(WorkspaceViewContext);

export function useWorkspaceHistoryBridge<State, Action>(
  value: { state: State; dispatch: (action: Action) => void; undo: () => void; redo: () => void; canUndo: boolean; canRedo: boolean },
  reducer: (state: State, action: Action) => State,
): void {
  const publisher = useContext(WorkspacePublishContext);
  const canonical = (reducer as unknown) === plannerReducerV2;
  const { state, dispatch, undo, redo, canUndo, canRedo } = value;
  useLayoutEffect(() => {
    if (!publisher || !canonical) return;
    // Bounded by exact reducer identity, not a guessed data shape.
    publisher.history({ data: state as unknown as PlannerDataV2,
      dispatch: dispatch as unknown as (action: PlannerActionV2) => void,
      undo, redo, canUndo, canRedo });
  }, [publisher, canonical, state, dispatch, undo, redo, canUndo, canRedo]);
}

export function useWorkspaceSelectionBridge(plannerId: string, select: (id: string) => void): void {
  const publisher = useContext(WorkspacePublishContext);
  useLayoutEffect(() => { publisher?.selection(plannerId, select); }, [publisher, plannerId, select]);
}
