import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createInitialPlannerDataV2, type Project } from '../types/v2';
import { ProjectList } from './ProjectList';

const makeProjects = (count: number): Project[] => Array.from({ length: count }, (_, index) => ({
  ...createInitialPlannerDataV2().projects[0], id: `board-${index}`, name: `Board ${index}`, pinned: index === 0,
}));
const callbacks = () => ({
  onCreateProject: vi.fn(), onRenameProject: vi.fn(), onUpdateProjectDescription: vi.fn(),
  onToggleProjectPin: vi.fn(), onMoveProject: vi.fn(), onDeleteProject: vi.fn(),
});

function Harness({ projects = makeProjects(9) }: { projects?: Project[] }) {
  const [active, setActive] = useState(projects[0].id);
  return <ProjectList projects={projects} activeProjectId={active} onSelectProject={setActive} {...callbacks()} />;
}

describe('project button navigation', () => {
  beforeEach(() => localStorage.clear());

  it('shows six buttons and expands, selects and keeps the active board when collapsed', () => {
    render(<Harness />);
    const list = screen.getByRole('list', { name: 'Project boards' });
    expect(within(list).getAllByRole('button')).toHaveLength(6);
    fireEvent.click(screen.getByRole('button', { name: 'Show more projects (3)' }));
    expect(within(list).getAllByRole('button')).toHaveLength(9);
    fireEvent.click(within(list).getByRole('button', { name: 'Select project Board 8' }));
    expect(within(list).getByRole('button', { name: 'Select project Board 8' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Show fewer projects' }));
    expect(within(list).getAllByRole('button')).toHaveLength(6);
    expect(within(list).getByRole('button', { name: 'Select project Board 8' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('filters by name without changing the active board and supports arrow focus', () => {
    render(<Harness />);
    const first = screen.getByRole('button', { name: 'Select project Board 0' });
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowDown' });
    expect(screen.getByRole('button', { name: 'Select project Board 1' })).toHaveFocus();
    expect(first).toHaveAttribute('aria-pressed', 'true');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find a project' }), { target: { value: 'missing' } });
    expect(screen.getByRole('status')).toHaveTextContent('Your active board is unchanged');
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(screen.getByRole('button', { name: 'Select project Board 0' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('disambiguates duplicate names without replacing entity IDs', () => {
    const source = makeProjects(2).map((project) => ({ ...project, name: 'Same name' }));
    render(<Harness projects={source} />);
    fireEvent.click(screen.getByRole('button', { name: 'Select project Same name, 2 of 2 with this name' }));
    expect(screen.getByRole('combobox', { name: 'Active project' })).toHaveValue('board-1');
  });

  it('saves a named accent across remount without touching planner callbacks', () => {
    const props = callbacks();
    const source = makeProjects(2);
    const { unmount } = render(<ProjectList projects={source} activeProjectId="board-0" onSelectProject={vi.fn()} {...props} />);
    fireEvent.click(screen.getByText(/Project color:/));
    fireEvent.click(screen.getByRole('radio', { name: 'Teal' }));
    expect(screen.getByRole('button', { name: 'Select project Board 0' })).toHaveAttribute('data-project-color', 'teal');
    expect(props.onRenameProject).not.toHaveBeenCalled();
    expect(props.onUpdateProjectDescription).not.toHaveBeenCalled();
    unmount();
    render(<ProjectList projects={source} activeProjectId="board-0" onSelectProject={vi.fn()} {...props} />);
    expect(screen.getByRole('button', { name: 'Select project Board 0' })).toHaveAttribute('data-project-color', 'teal');
  });
});
