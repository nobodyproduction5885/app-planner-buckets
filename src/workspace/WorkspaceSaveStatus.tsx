import { useEffect, useRef, useState } from 'react';
import { getPlannerStorageRuntimeTarget } from '../storage/plannerStorageBridge';
import { useWorkspaceView } from './WorkspaceContext';
import './workspaceSafety.css';

/** Read-only status projection; Retry delegates to the existing durable save queue. */
export function WorkspaceSaveStatus() {
  const view = useWorkspaceView();
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const status = view?.storageStatus;
  useEffect(() => { if (status?.phase === 'saved') setRetryError(null); }, [status?.phase]);
  if (!view?.history) return null;
  const target = getPlannerStorageRuntimeTarget();
  const failed = status?.phase === 'error' || Boolean(status?.error);
  const readOnly = Boolean(status && (!status.writable || status.phase === 'read-only'));
  const text = view.blockedReason ?? (failed ? 'Save failed — changes are not confirmed saved'
    : status?.phase === 'saving' ? 'Saving locally…'
      : status?.phase === 'saved' ? 'Saved locally'
        : status ? 'Storage ready' : 'Save status unavailable');
  const retry = async () => {
    if (view.blocked || retrying || !target?.retry) return;
    setRetrying(true); setRetryError(null);
    try { await target.retry(); }
    catch { if (mounted.current) setRetryError('Retry failed. Pending changes are not confirmed saved.'); }
    finally { if (mounted.current) setRetrying(false); }
  };
  return <section className="workspace-save-status" data-save-failed={failed || Boolean(retryError)} aria-label="Workspace save status">
    <span role={failed || readOnly ? 'alert' : 'status'}>{text}</span>
    {status?.warning ? <span className="workspace-save-warning">{status.warning}</span> : null}
    {status?.error ? <span className="workspace-save-warning">{status.error}</span> : null}
    {failed && target?.retry ? <button type="button" className="secondary-button" disabled={view.blocked || retrying} onClick={() => { void retry(); }}>
      {retrying ? 'Retrying save…' : 'Retry workspace save'}
    </button> : null}
    {retryError ? <span role="alert">{retryError}</span> : null}
  </section>;
}
