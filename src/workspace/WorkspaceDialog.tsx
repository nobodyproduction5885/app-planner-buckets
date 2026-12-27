import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { WorkspaceSaveStatus } from './WorkspaceSaveStatus';

/** Native modal semantics provide focus containment and background inertness. */
export function WorkspaceDialog({ open, title, className = '', onClose, children }: {
  open: boolean; title: string; className?: string; onClose: () => void; children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const closeRef = useRef(onClose);
  useLayoutEffect(() => { closeRef.current = onClose; }, [onClose]);
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog || !open) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    }
    dialog.querySelector<HTMLElement>('[data-dialog-heading]')?.focus();
    return () => {
      if (dialog.open) {
        if (typeof dialog.close === 'function') dialog.close(); else dialog.removeAttribute('open');
      }
      if (previous?.isConnected && !previous.closest('[hidden]')) previous.focus();
      else document.querySelector<HTMLElement>('.workspace-bar button:not(:disabled)')?.focus();
    };
  }, [open]);
  // The native cancel event remains the sole Escape-close path; editors may defer it.
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const cancel = (event: Event) => { event.preventDefault(); closeRef.current(); };
    dialog.addEventListener('cancel', cancel);
    return () => dialog.removeEventListener('cancel', cancel);
  }, []);
  return <dialog ref={ref} className={`workspace-dialog ${className}`} aria-label={title} onKeyDown={(event) => event.stopPropagation()}>
    {open ? <>
      <header className="workspace-dialog-header"><h2 tabIndex={-1} data-dialog-heading>{title}</h2>
        <button type="button" className="secondary-button" onClick={() => closeRef.current()}>Close</button>
      </header>
      <WorkspaceSaveStatus />
      {children}
    </> : null}
  </dialog>;
}
