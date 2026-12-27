import { describe, expect, it } from 'vitest';
import {
  STARTER_TEMPLATE_RECIPES,
  TEMPLATE_TIPS_STORAGE_KEY,
  getStarterTemplateRecipe,
  loadTemplateTipsPreference,
  resolveStarterProjectName,
  saveTemplateTipsPreference,
} from './templateGuidance';

const memoryStorage = () => {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    values,
  };
};

describe('template guidance', () => {
  it('defines the three distinct starter project recipes with example tasks', () => {
    expect(STARTER_TEMPLATE_RECIPES.map((recipe) => recipe.id)).toEqual([
      'simple-work-board',
      'personal-weekly-plan',
      'project-launch',
    ]);
    expect(getStarterTemplateRecipe('simple-work-board').buckets).toEqual([
      'Backlog',
      'Ready',
      'In Progress',
      'Blocked',
      'Done',
    ]);
    expect(getStarterTemplateRecipe('personal-weekly-plan').buckets).toEqual([
      'Inbox',
      'This Week',
      'Today',
      'Waiting',
      'Completed',
    ]);
    expect(getStarterTemplateRecipe('project-launch').buckets).toEqual([
      'Ideas',
      'Planning',
      'Build',
      'Review',
      'Launch',
      'Follow-up',
    ]);
    expect(STARTER_TEMPLATE_RECIPES.every((recipe) => recipe.tasks.length >= 2)).toBe(true);
    expect(STARTER_TEMPLATE_RECIPES.every((recipe) => (
      recipe.tasks.every((task) => (
        task.bucketName === null || recipe.buckets.includes(task.bucketName)
      ))
    ))).toBe(true);
  });

  it('defaults helpful tips on and persists explicit preference changes', () => {
    const storage = memoryStorage();

    expect(loadTemplateTipsPreference(storage)).toBe(true);
    saveTemplateTipsPreference(storage, false);
    expect(storage.values.get(TEMPLATE_TIPS_STORAGE_KEY)).toBe('false');
    expect(loadTemplateTipsPreference(storage)).toBe(false);
    saveTemplateTipsPreference(storage, true);
    expect(loadTemplateTipsPreference(storage)).toBe(true);
  });

  it('keeps Templates available when preference storage throws on read or write', () => {
    const blocked = {
      getItem: (): string | null => { throw new Error('storage denied'); },
      setItem: (): void => { throw new Error('storage denied'); },
    };
    expect(loadTemplateTipsPreference(blocked)).toBe(true);
    expect(saveTemplateTipsPreference(blocked, false)).toBe(false);
    expect(saveTemplateTipsPreference(blocked, true)).toBe(false);
  });

  it('resolves starter project names deterministically without replacing an existing project', () => {
    expect(resolveStarterProjectName('', 'Simple Work Board', ['Alpha'])).toBe('Simple Work Board');
    expect(resolveStarterProjectName('Simple Work Board', 'Fallback', ['simple work board'])).toBe('Simple Work Board (2)');
    expect(resolveStarterProjectName('Simple Work Board', 'Fallback', [
      'Simple Work Board',
      'Simple Work Board (2)',
    ])).toBe('Simple Work Board (3)');
  });

  it('keeps duplicate-name suffixes inside the project name limit', () => {
    const longName = 'A'.repeat(80);
    const resolved = resolveStarterProjectName(longName, 'Fallback', [longName]);
    expect(resolved.length).toBeLessThanOrEqual(80);
    expect(resolved.endsWith(' (2)')).toBe(true);
  });
});
