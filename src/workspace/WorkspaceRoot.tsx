import { useCallback, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { PlannerActionV2 } from '../state/plannerReducerV2';
import { getPlannerStorageRuntimeTarget, type RuntimeStorageStatus } from '../storage/plannerStorageBridge';
import type { WorkspaceRoute } from '../types/workspace';
import { routeExists } from '../services/workspaceSelectors';
import { useProjectColorChanges } from '../hooks/useProjectColors';
import {
  WorkspacePublishContext, WorkspaceViewContext,
  type WorkspaceHistory, type WorkspacePublishers, type WorkspaceView,
} from './WorkspaceContext';
import { WorkspaceToolbar, WorkspaceOverview } from './WorkspaceOverview';
import { WorkspaceExpanse } from './WorkspaceExpanse';
import { WorkspaceTaskDialog } from './WorkspaceTaskDialog';
import { WorkspaceSaveStatus } from './WorkspaceSaveStatus';

/** A view over App's live history controller. It owns no planner-data writer. */
export function WorkspaceRoot({ children }: { children: ReactNode }) {
  const [history, setHistory] = useState<WorkspaceHistory | null>(null);
  const historyRef = useRef<WorkspaceHistory | null>(null);
  const selectionRef = useRef<((id: string) => void) | null>(null);
  const [activePlannerId, setActivePlannerId] = useState('');
  const [requestedRoute, setRequestedRoute] = useState<WorkspaceRoute | null>(null);
  const [suspended, setSuspended] = useState(true);
  const suspendedRef = useRef(true);
  const [storageStatus, setStorageStatus] = useState<RuntimeStorageStatus | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [taskId, setTaskId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const focusPending = useRef(false);
  useProjectColorChanges();

  const publishers = useMemo<WorkspacePublishers>(() => ({
    history: (value) => {
      historyRef.current = value;
      setHistory((current) => current && current.data === value.data && current.canUndo === value.canUndo
        && current.canRedo === value.canRedo && current.dispatch === value.dispatch ? current : value);
    },
    selection: (id, select) => { selectionRef.current = select; setActivePlannerId(id); },
    suspended: (value) => { suspendedRef.current = value; setSuspended(value); },
    status: (value) => setStorageStatus((current) => current && current.phase === value.phase
      && current.writable === value.writable && current.error === value.error && current.warning === value.warning
      && current.mode === value.mode && current.lastSavedAt === value.lastSavedAt ? current : value),
  }), []);

  const mutable = useCallback(() => {
    if (!historyRef.current || suspendedRef.current) {
      setNotice('Workspace edits are paused while planner storage is preparing or restoring.'); return false;
    }
    try {
      const status = getPlannerStorageRuntimeTarget()?.getStatus();
      if (status && (!status.writable || status.phase === 'read-only')) {
        setNotice('This planner is read-only. Workspace edits cannot be saved.'); return false;
      }
    } catch {
      setNotice('Storage status is unavailable. No workspace edit was applied.'); return false;
    }
    setNotice(null); return true;
  }, []);
  const dispatch = useCallback((action: PlannerActionV2) => { if (mutable()) historyRef.current?.dispatch(action); }, [mutable]);
  const undo = useCallback(() => { if (mutable()) historyRef.current?.undo(); }, [mutable]);
  const redo = useCallback(() => { if (mutable()) historyRef.current?.redo(); }, [mutable]);
  const openPlanner = useCallback((id: string) => {
    if (!historyRef.current?.data.projects.some((entry) => entry.id === id) || !selectionRef.current) {
      setNotice('That planner is no longer available.'); return;
    }
    focusPending.current = true;
    selectionRef.current(id);
    setRequestedRoute(null); setExpanded(false); setTaskId(null);
  }, []);
  const navigate = useCallback((route: WorkspaceRoute) => {
    if (route.kind === 'planner') { openPlanner(route.id); return; }
    const data = historyRef.current?.data;
    if (!data) return;
    focusPending.current = true;
    setRequestedRoute(routeExists(data, route) ? route : { kind: 'all' });
    setExpanded(false); setTaskId(null);
  }, [openPlanner]);
  const openTask = useCallback((id: string) => {
    if (!historyRef.current?.data.tasks.some((entry) => entry.id === id)) return;
    setExpanded(false); setTaskId(id);
  }, []);
  const expand = useCallback(() => setExpanded(true), []);

  const initialRoute: WorkspaceRoute = activePlannerId ? { kind: 'planner', id: activePlannerId } : { kind: 'all' };
  const candidate = requestedRoute ?? initialRoute;
  const route: WorkspaceRoute = history && !routeExists(history.data, candidate) ? { kind: 'all' } : candidate;
  const routeId = 'id' in route ? route.id : '';
  const readOnly = Boolean(storageStatus && (!storageStatus.writable || storageStatus.phase === 'read-only'));
  const blocked = !history || suspended || readOnly;
  const blockedReason = suspended ? 'Edits paused during storage initialization or Restore.' : readOnly ? 'Read-only storage.' : null;
  const view = useMemo<WorkspaceView>(() => ({
    history, activePlannerId, route, blocked, blockedReason, storageStatus,
    dispatch, undo, redo, navigate, openPlanner, openTask, expand,
  }), [history, activePlannerId, route.kind, routeId, blocked, blockedReason, storageStatus, dispatch, undo, redo, navigate, openPlanner, openTask, expand]);
  const overview = Boolean(history) && route.kind !== 'planner';

  useLayoutEffect(() => {
    if (!focusPending.current || !history || expanded || taskId) return;
    const target = overview ? surfaceRef.current?.querySelector<HTMLElement>('.workspace-overview h1')
      : surfaceRef.current?.querySelector<HTMLElement>('.workspace-planner-surface:not([hidden]) .board-frame, .workspace-planner-surface:not([hidden]) h1');
    if (!target) return;
    if (!target.hasAttribute('tabindex')) target.tabIndex = -1;
    target.focus({ preventScroll: true });
    focusPending.current = false;
  }, [route.kind, routeId, history, overview, expanded, taskId]);

  const handleWorkspaceKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target;
    if (!(target instanceof Element) || target.closest('.workspace-planner-surface')) return;
    event.stopPropagation();
    if (target.closest('input, textarea, select, [contenteditable="true"]') || !(event.ctrlKey || event.metaKey)) return;
    const key = event.key.toLowerCase();
    if (key === 'z' || key === 'y') {
      event.preventDefault(); if (key === 'y' || event.shiftKey) redo(); else undo();
    }
  };

  return <WorkspacePublishContext.Provider value={publishers}><WorkspaceViewContext.Provider value={view}>
    <div ref={surfaceRef} className="workspace-root" onKeyDown={handleWorkspaceKey}>
      <WorkspaceToolbar />
      <WorkspaceSaveStatus />
      {notice ? <p className="workspace-notice" role="status">{notice}</p> : null}
      <div className="workspace-planner-surface" hidden={overview}>{children}</div>
      {overview ? <WorkspaceOverview /> : null}
      <WorkspaceExpanse open={expanded} onClose={() => setExpanded(false)} />
      <WorkspaceTaskDialog taskId={taskId} onClose={() => setTaskId(null)} />
    </div>
  </WorkspaceViewContext.Provider></WorkspacePublishContext.Provider>;
}
