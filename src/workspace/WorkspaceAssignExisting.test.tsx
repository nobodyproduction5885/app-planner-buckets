import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createInitialPlannerDataV2 } from '../types/v2';
import { createEmptyWorkspace } from '../types/workspace';
import { WorkspaceViewContext, type WorkspaceView } from './WorkspaceContext';
import { WorkspaceAssignExisting } from './WorkspaceForms';

describe('empty higher-level project assignment', () => {
  it('explains why an empty existing-project selector cannot move anything', () => {
    const data = createInitialPlannerDataV2();
    data.workspace = {
      ...createEmptyWorkspace(),
      groups: [{ kind: 'area', id: 'acceptance-area', name: 'Acceptance Area', parentId: null }],
    };
    const noop = vi.fn();
    const view: WorkspaceView = {
      history: { data, dispatch: noop, undo: noop, redo: noop, canUndo: false, canRedo: false },
      activePlannerId: data.projects[0].id,
      route: { kind: 'area', id: 'acceptance-area' },
      blocked: false,
      blockedReason: null,
      storageStatus: null,
      dispatch: noop, undo: noop, redo: noop,
      navigate: noop, openPlanner: noop, openTask: noop, expand: noop,
    };
    render(<WorkspaceViewContext.Provider value={view}><WorkspaceAssignExisting /></WorkspaceViewContext.Provider>);
    expect(screen.getByRole('combobox', { name: 'Project' })).toBeDisabled();
    expect(screen.getByText('No existing projects to move. Create a Project at this level first.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Move into this area' })).toBeDisabled();
    expect(view.dispatch).not.toHaveBeenCalled();
  });
});
