import { useContext, useEffect, useLayoutEffect } from 'react';
import type { PlannerDataV2 } from '../types/v2';
import { savePlannerDataV2ToLocalStorage } from '../services/plannerPersistence';
import { getPlannerStorageRuntimeTarget, type RuntimeStorageStatus } from '../storage/plannerStorageBridge';
import { WorkspacePublishContext } from '../workspace/WorkspaceContext';

export const describeStorageSave = (status: RuntimeStorageStatus): string => {
  if (!status.writable || status.phase === 'read-only') return 'Read-only — changes cannot be saved';
  if (status.phase === 'saving') return 'Saving…';
  if (status.phase === 'error') return `Could not save: ${status.error ?? 'storage error'}`;
  if (status.phase === 'saved') return 'Saved locally';
  return 'Storage ready';
};

export function usePlannerStoragePersistence(data: PlannerDataV2, report: (message: string) => void, suspended = false): void {
  const publisher = useContext(WorkspacePublishContext);
  useLayoutEffect(() => {
    let active = true;
    let observed: RuntimeStorageStatus | null = null;
    let unsubscribe: (() => void) | undefined;
    const target = getPlannerStorageRuntimeTarget();
    const observe = (status: RuntimeStorageStatus) => {
      if (!active) return;
      observed = status;
      report(describeStorageSave(status));
      publisher?.status(status);
    };
    const failed = (error: unknown) => {
      if (!active) return;
      const writable = observed?.writable ?? !target;
      observe({ ...observed, mode: target?.mode ?? 'browser-local-storage', writable,
        phase: writable ? 'error' : 'read-only',
        error: error instanceof Error ? error.message : 'Storage save failed.' });
    };
    publisher?.suspended(suspended);
    try {
      if (target) {
        observe(target.getStatus());
        unsubscribe = target.subscribe?.(observe);
      }
      if (!suspended) {
        // This remains the only persistence owner. Publishing status does not write data.
        if (target) {
          void target.save(data).catch(failed);
        } else {
          const result = savePlannerDataV2ToLocalStorage(data);
          const browserStatus: RuntimeStorageStatus = { mode: 'browser-local-storage', writable: true,
            phase: 'saved', warning: null, error: null };
          if (result) {
            observe({ ...browserStatus, phase: 'saving' });
            void result.then(() => observe(browserStatus), failed);
          } else observe(browserStatus);
        }
      }
    } catch (error) { failed(error); }
    return () => { active = false; unsubscribe?.(); };
  }, [data, report, suspended, publisher]);
  useEffect(() => {
    const blocked = (event: Event): void => { report(String((event as CustomEvent).detail)); };
    window.addEventListener('planner-storage-close-blocked', blocked);
    return () => window.removeEventListener('planner-storage-close-blocked', blocked);
  }, [report]);
}
