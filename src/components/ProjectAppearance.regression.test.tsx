import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInitialPlannerDataV2 } from '../types/v2';
import { useProjectColorPreferences } from '../hooks/useProjectColors';
import { projectColorStorageKey, saveProjectColor } from '../services/projectAppearance';
import { ProjectList } from './ProjectList';

const colorId = 'synthetic-color-sync';

// This test suite uses a Storage-compatible in-memory object (not a WebIDL Storage).
// Populate the synthetic event's storageArea after construction to preserve
// the same-profile identity check without changing the production event handler.
const dispatchProfileStorageEvent = (key: string | null, newValue: string | null = null): void => {
  const event = new StorageEvent('storage', { key, newValue });
  Object.defineProperty(event, 'storageArea', { configurable: true, value: localStorage });
  window.dispatchEvent(event);
};
const callbacks = () => ({
  onSelectProject: vi.fn(), onCreateProject: vi.fn(), onRenameProject: vi.fn(), onUpdateProjectDescription: vi.fn(),
  onToggleProjectPin: vi.fn(), onMoveProject: vi.fn(), onDeleteProject: vi.fn(),
});
beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.restoreAllMocks();
  act(() => { saveProjectColor(colorId, null); });
});

describe('live display preferences and recoverable project search', () => {
  it('notifies both mounted readers after same-document writes and reset', () => {
    const { result } = renderHook(() => [useProjectColorPreferences([colorId]), useProjectColorPreferences([colorId])]);
    act(() => { expect(saveProjectColor(colorId, 'teal')).toBe(true); });
    expect(result.current.map((colors) => colors.get(colorId))).toEqual(['teal', 'teal']);
    act(() => { saveProjectColor(colorId, null); });
    expect(result.current.map((colors) => colors.get(colorId))).toEqual([null, null]);
  });

  it('observes another same-profile document change and clear without writing planner data', () => {
    const { result } = renderHook(() => useProjectColorPreferences([colorId]));
    act(() => {
      localStorage.setItem(projectColorStorageKey(colorId), 'rose');
      dispatchProfileStorageEvent(projectColorStorageKey(colorId), 'rose');
    });
    expect(result.current.get(colorId)).toBe('rose');
    act(() => {
      localStorage.clear();
      dispatchProfileStorageEvent(null);
    });
    expect(result.current.get(colorId)).toBeNull();
    expect(localStorage.getItem('planner-buckets:data:v2')).toBeNull();
  });

  it('keeps failed color writes consistent for the session and reports failure', () => {
    const { result } = renderHook(() => [useProjectColorPreferences([colorId]), useProjectColorPreferences([colorId])]);
    act(() => { saveProjectColor(colorId, 'blue'); });
    const write = vi.spyOn(localStorage, 'setItem').mockImplementationOnce(() => { throw new Error('Synthetic preference quota'); });
    act(() => { expect(saveProjectColor(colorId, 'amber')).toBe(false); });
    expect(result.current.map((colors) => colors.get(colorId))).toEqual(['amber', 'amber']);
    expect(localStorage.getItem(projectColorStorageKey(colorId))).toBe('blue');
    write.mockRestore();
    act(() => { saveProjectColor(colorId, null); });
    expect(result.current.map((colors) => colors.get(colorId))).toEqual([null, null]);
  });

  it('keeps Clear search available if the collection shrinks below six items', () => {
    const initial = createInitialPlannerDataV2().projects[0];
    const projects = Array.from({ length: 9 }, (_, index) => ({ ...initial, id: `filter-${index}`, name: `Board ${index}` }));
    const props = callbacks();
    const { rerender } = render(<ProjectList projects={projects} activeProjectId="filter-0" {...props} />);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find a project' }), { target: { value: 'Board 8' } });
    rerender(<ProjectList projects={projects.slice(0, 3)} activeProjectId="filter-0" {...props} />);
    expect(screen.getByRole('searchbox', { name: 'Find a project' })).toHaveValue('Board 8');
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(within(screen.getByRole('list', { name: 'Project boards' })).getAllByRole('button')).toHaveLength(3);
    expect(screen.getByRole('button', { name: 'Select project Board 0' })).toHaveAttribute('aria-pressed', 'true');
    expect(props.onSelectProject).not.toHaveBeenCalled();
  });
});
