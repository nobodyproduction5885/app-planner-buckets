import type { PlannerData } from '../types';
import { plannerReducer, type PlannerAction } from '../state/plannerReducer';
import { usePlannerHistory as useCoreHistory } from './usePlannerHistoryCore';
import { useWorkspaceHistoryBridge } from '../workspace/WorkspaceContext';

type Reducer<State, Action> = (state: State, action: Action) => State;

/** Preserve the single undo/redo owner; expose its v2 controller only inside WorkspaceRoot. */
export function usePlannerHistory<State = PlannerData, Action = PlannerAction>(
  initialState: State,
  reducer: Reducer<State, Action> = plannerReducer as unknown as Reducer<State, Action>,
) {
  const history = useCoreHistory(initialState, reducer);
  useWorkspaceHistoryBridge(history, reducer);
  return history;
}
