import { useContext, useEffect } from 'react';
import { WorkspaceViewContext } from '../workspace/WorkspaceContext';

export interface KeyboardShortcutHandlers {
    onCopy?: () => void;
    onPaste?: () => void;
    onUndo?: () => void;
    onRedo?: () => void;
}

/** Planner shortcuts never act on a hidden board while a hierarchy surface owns focus. */
export const usePlannerKeyboardShortcuts = (handlers: KeyboardShortcutHandlers): void => {
    const workspace = useContext(WorkspaceViewContext);
    const overviewActive = Boolean(workspace && workspace.route.kind !== 'planner');
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.defaultPrevented || overviewActive) return;
            const target = event.target as HTMLElement | null;
            if (target instanceof Element && target.closest('input, textarea, select, [contenteditable="true"], .workspace-dialog, .workspace-bar, .workspace-overview')) return;
            const withMeta = event.ctrlKey || event.metaKey;
            if (!withMeta) return;
            const key = event.key.toLowerCase();
            if ((key === 'z' && event.shiftKey) || key === 'y') {
                event.preventDefault(); handlers.onRedo?.(); return;
            }
            if (key === 'z') { event.preventDefault(); handlers.onUndo?.(); return; }
            if (key === 'c') { event.preventDefault(); handlers.onCopy?.(); return; }
            if (key === 'v') { event.preventDefault(); handlers.onPaste?.(); }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [handlers, overviewActive]);
};
