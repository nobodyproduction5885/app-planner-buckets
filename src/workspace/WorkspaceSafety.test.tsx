import { useCallback } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlannerDataV2 } from '../types/v2';
import { workspaceFixture } from '../test/workspaceFixture';
import { plannerReducerV2, type PlannerActionV2 } from '../state/plannerReducerV2';
import { usePlannerHistory } from '../hooks/usePlannerHistory';
import { usePlannerStoragePersistence } from '../hooks/usePlannerStoragePersistence';
import { registerPlannerStorageRuntimeBridge, resetPlannerStorageRuntimeBridgeForTests, type RuntimeStorageStatus } from '../storage/plannerStorageBridge';
import { WorkspaceRoot } from './WorkspaceRoot';
import { WorkspaceTaskDialog } from './WorkspaceTaskDialog';
import { TaskWorkspaceLinks } from './TaskWorkspaceLinks';
import { WorkspaceViewContext, useWorkspaceSelectionBridge, type WorkspaceView } from './WorkspaceContext';

const showDescriptor = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal');
const closeDescriptor = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close');
beforeEach(() => {
  localStorage.clear(); resetPlannerStorageRuntimeBridgeForTests();
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value(this: HTMLDialogElement) { this.setAttribute('open', ''); } });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value(this: HTMLDialogElement) { this.removeAttribute('open'); } });
});
afterEach(() => {
  vi.restoreAllMocks(); resetPlannerStorageRuntimeBridgeForTests();
  if (showDescriptor) Object.defineProperty(HTMLDialogElement.prototype, 'showModal', showDescriptor); else Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  if (closeDescriptor) Object.defineProperty(HTMLDialogElement.prototype, 'close', closeDescriptor); else Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
});

function makeView(data: PlannerDataV2): WorkspaceView {
  return { history: { data, dispatch: vi.fn(), undo: vi.fn(), redo: vi.fn(), canUndo: true, canRedo: false },
    activePlannerId: 'planner-alpha', route: { kind: 'planner', id: 'planner-alpha' }, blocked: false, blockedReason: null,
    storageStatus: { writable: true, phase: 'saved' }, dispatch: vi.fn(), undo: vi.fn(), redo: vi.fn(), navigate: vi.fn(),
    openPlanner: vi.fn(), openTask: vi.fn(), expand: vi.fn() };
}
function Harness({ seed }: { seed: PlannerDataV2 }) {
  const history = usePlannerHistory<PlannerDataV2, PlannerActionV2>(seed, plannerReducerV2);
  const report = useCallback((_message: string) => undefined, []);
  const select = useCallback((_id: string) => undefined, []);
  useWorkspaceSelectionBridge('planner-alpha', select);
  usePlannerStoragePersistence(history.state, report);
  return <main><h1>Synthetic owning planner</h1></main>;
}

describe('workspace draft and save safety', () => {
  it('retains a dirty draft on Close and native cancel until explicitly discarded', () => {
    const view = makeView(workspaceFixture()); const onClose = vi.fn();
    render(<WorkspaceViewContext.Provider value={view}><WorkspaceTaskDialog taskId="task-alpha" onClose={onClose} /></WorkspaceViewContext.Provider>);
    const dialog = screen.getByRole('dialog', { name: 'Task and shared references' });
    fireEvent.change(within(dialog).getByLabelText('Task title'), { target: { value: 'Unsaved synthetic draft' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(onClose).not.toHaveBeenCalled();
    expect(within(dialog).getByRole('alert', { name: 'Unsaved task changes' })).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Continue editing' }));
    expect(within(dialog).getByLabelText('Task title')).toHaveValue('Unsaved synthetic draft');
    fireEvent(dialog, new Event('cancel', { cancelable: true }));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Discard and close' }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(view.dispatch).not.toHaveBeenCalled();
  });

  it('does not replace a dirty draft when the canonical task changes', () => {
    const data = workspaceFixture(); const view = makeView(data); const close = vi.fn();
    const { rerender } = render(<WorkspaceViewContext.Provider value={view}><WorkspaceTaskDialog taskId="task-alpha" onClose={close} /></WorkspaceViewContext.Provider>);
    fireEvent.change(screen.getByLabelText('Task title'), { target: { value: 'Local unsaved draft' } });
    const changed = { ...data, tasks: data.tasks.map((task) => task.id === 'task-alpha' ? { ...task, title: 'Changed canonical title' } : task) };
    rerender(<WorkspaceViewContext.Provider value={{ ...view, history: { ...view.history!, data: changed } }}><WorkspaceTaskDialog taskId="task-alpha" onClose={close} /></WorkspaceViewContext.Provider>);
    expect(screen.getByLabelText('Task title')).toHaveValue('Local unsaved draft');
    expect(screen.getByText('The task changed after this draft was opened.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save task' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Reload current task' }));
    fireEvent.click(screen.getByRole('button', { name: 'Discard and reload task' }));
    expect(screen.getByLabelText('Task title')).toHaveValue('Changed canonical title');
  });

  it('identifies the source planner and repository on a destination-side shared task', () => {
    const data = workspaceFixture();
    data.workspace!.repositoryLabels.push({ kind: 'project', id: 'project-alpha', label: 'synthetic/alpha' });
    const view = { ...makeView(data), route: { kind: 'project' as const, id: 'project-beta' } };
    render(<WorkspaceViewContext.Provider value={view}><TaskWorkspaceLinks taskId="task-alpha" /></WorkspaceViewContext.Provider>);
    expect(screen.getByText('Shared from @Alpha planner · synthetic/alpha')).toBeInTheDocument();
    expect(data.tasks).toHaveLength(4);
  });

  it('keeps failed saves visible after zooming up and retries only through the native target', async () => {
    const seed = workspaceFixture();
    let status: RuntimeStorageStatus = { mode: 'desktop-file', writable: true, phase: 'idle', dataPath: 'synthetic-path-not-for-display.json' };
    let listener: ((value: RuntimeStorageStatus) => void) | undefined;
    const save = vi.fn(async () => { throw new Error('Synthetic writer failure'); });
    const retry = vi.fn(async () => { status = { ...status, phase: 'saved', error: null }; listener?.(status); });
    registerPlannerStorageRuntimeBridge({ mode: 'desktop-file', getStatus: () => status, save, retry,
      subscribe: (next) => { listener = next; next(status); return () => { listener = undefined; }; } }, seed, null);
    render(<WorkspaceRoot><Harness seed={seed} /></WorkspaceRoot>);
    await screen.findByText('Save failed — changes are not confirmed saved');
    fireEvent.click(screen.getByRole('button', { name: '↑ Up one level' }));
    const feedback = screen.getByRole('region', { name: 'Workspace save status' });
    expect(within(feedback).getByText('Synthetic writer failure')).toBeInTheDocument();
    expect(screen.queryByText('synthetic-path-not-for-display.json')).not.toBeInTheDocument();
    fireEvent.click(within(feedback).getByRole('button', { name: 'Retry workspace save' }));
    await within(feedback).findByText('Saved locally');
    expect(retry).toHaveBeenCalledOnce(); expect(save).toHaveBeenCalledOnce();
  });

  it('publishes browser-save failures when no runtime adapter is installed', async () => {
    // The test setup installs an in-memory localStorage object with own methods.
    // Inject failure at the same object used by browser persistence.
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('Synthetic quota failure'); });
    render(<WorkspaceRoot><Harness seed={workspaceFixture()} /></WorkspaceRoot>);
    expect(await screen.findByText('Save failed — changes are not confirmed saved')).toBeInTheDocument();
    expect(screen.queryByText('Saved locally')).not.toBeInTheDocument();
  });
});

it('submits planning fields from a shared task without changing ownership', () => {
  const view = makeView(workspaceFixture());
  render(<WorkspaceViewContext.Provider value={view}><WorkspaceTaskDialog taskId="task-alpha" onClose={vi.fn()} /></WorkspaceViewContext.Provider>);
  fireEvent.change(screen.getByLabelText('Priority'), { target: { value: '1' } });
  fireEvent.change(screen.getByLabelText('Resource tag'), { target: { value: ' Writing ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save task' }));
  expect(view.dispatch).toHaveBeenCalledWith(expect.objectContaining({
    type: 'WORKSPACE_EDIT_TASK', taskId: 'task-alpha',
    expected: expect.objectContaining({ priority: 0, resourceTags: [], projectId: 'planner-alpha' }),
    draft: expect.objectContaining({ priority: 1, resourceTags: ['writing'] }),
  }));
});
