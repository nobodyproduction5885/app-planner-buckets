import { describe, expect, it } from 'vitest';
import { createInitialPlannerDataV2, type Project } from '../types/v2';
import {
  defaultProjectColor, filterProjects, isProjectColor, previewProjects,
  PROJECT_COLORS, PROJECT_COLOR_STORAGE_PREFIX, readProjectColor, saveProjectColor,
} from './projectAppearance';

const projects = (count: number): Project[] => Array.from({ length: count }, (_, index) => ({
  ...createInitialPlannerDataV2().projects[0], id: `board-${index}`, name: `Board ${index}`, pinned: index === 0,
}));
const memoryStorage = () => {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
};

describe('project appearance and bounded navigation', () => {
  it('shows six projects, retains an active project beyond the preview, and expands without changing order', () => {
    const source = projects(11);
    expect(previewProjects(source, 'board-0', false).map((item) => item.id)).toEqual(source.slice(0, 6).map((item) => item.id));
    const preview = previewProjects(source, 'board-10', false);
    expect(preview).toHaveLength(6);
    expect(preview[5].id).toBe('board-10');
    expect(previewProjects(source, 'board-10', true)).toEqual(source);
    expect(source[5].id).toBe('board-5');
  });

  it('uses deterministic valid defaults and case-insensitive name filtering', () => {
    expect(defaultProjectColor('board-stable')).toBe(defaultProjectColor('board-stable'));
    expect(PROJECT_COLORS.some((color) => color.id === defaultProjectColor('board-stable'))).toBe(true);
    expect(filterProjects(projects(8), ' BOARD 3 ').map((item) => item.id)).toEqual(['board-3']);
    expect(isProjectColor('url(untrusted)')).toBe(false);
  });

  it('persists only a named per-ID display color and resets to automatic', () => {
    const storage = memoryStorage();
    expect(readProjectColor('board-a', storage)).toBeNull();
    expect(saveProjectColor('board-a', 'teal', storage)).toBe(true);
    expect(readProjectColor('board-a', storage)).toBe('teal');
    expect(readProjectColor('board-b', storage)).toBeNull();
    expect([...storage.values.keys()].every((key) => key.startsWith(PROJECT_COLOR_STORAGE_PREFIX))).toBe(true);
    expect(saveProjectColor('board-a', null, storage)).toBe(true);
    expect(readProjectColor('board-a', storage)).toBeNull();
  });

  it('ignores malformed preferences and returns failure when storage is unavailable', () => {
    expect(readProjectColor('board', { getItem: () => 'not-a-color' })).toBeNull();
    const unavailable = {
      getItem: (): string | null => { throw new Error('blocked'); },
      setItem: () => { throw new Error('blocked'); },
      removeItem: () => { throw new Error('blocked'); },
    };
    expect(readProjectColor('board', unavailable)).toBeNull();
    expect(saveProjectColor('board', 'rose', unavailable)).toBe(false);
    expect(saveProjectColor('board', null, unavailable)).toBe(false);
  });
});
