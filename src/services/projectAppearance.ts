import type { Project } from '../types/v2';

/** Local display preferences only: never task state or an organization taxonomy. */
export const PROJECT_COLOR_STORAGE_PREFIX = 'planner-buckets:ui:project-color:v1:';
export const PROJECT_PREVIEW_COUNT = 6;
export const PROJECT_COLORS = [
  { id: 'blue', label: 'Blue' }, { id: 'teal', label: 'Teal' },
  { id: 'green', label: 'Green' }, { id: 'amber', label: 'Amber' },
  { id: 'violet', label: 'Violet' }, { id: 'rose', label: 'Rose' },
  { id: 'cyan', label: 'Cyan' }, { id: 'slate', label: 'Slate' },
] as const;
export type ProjectColor = typeof PROJECT_COLORS[number]['id'];
type ColorStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const pendingColors = new Map<string, ProjectColor | null>();
const listeners = new Set<() => void>();
const notify = () => { for (const listener of [...listeners]) listener(); };

export const isProjectColor = (value: unknown): value is ProjectColor => (
  typeof value === 'string' && PROJECT_COLORS.some((color) => color.id === value)
);
export const projectColorStorageKey = (projectId: string): string => PROJECT_COLOR_STORAGE_PREFIX + encodeURIComponent(projectId);

export const defaultProjectColor = (projectId: string): ProjectColor => {
  let hash = 2166136261;
  for (let index = 0; index < projectId.length; index += 1) hash = Math.imul(hash ^ projectId.charCodeAt(index), 16777619);
  return PROJECT_COLORS[(hash >>> 0) % PROJECT_COLORS.length].id;
};

export function readProjectColor(projectId: string, storage?: Pick<ColorStorage, 'getItem'>): ProjectColor | null {
  try {
    const key = projectColorStorageKey(projectId);
    // Failed default-profile writes stay consistent across mounted views for this session.
    if (!storage && pendingColors.has(key)) return pendingColors.get(key) ?? null;
    const value = (storage ?? window.localStorage).getItem(key);
    return isProjectColor(value) ? value : null;
  } catch { return null; }
}

export function saveProjectColor(projectId: string, color: ProjectColor | null, storage?: ColorStorage): boolean {
  if (!projectId || (color !== null && !isProjectColor(color))) return false;
  let key: string;
  try { key = projectColorStorageKey(projectId); } catch { return false; }
  let saved = false;
  try {
    const target = storage ?? window.localStorage;
    if (color === null) target.removeItem(key); else target.setItem(key, color);
    saved = true;
  } catch { /* Keep only a session preference; do not touch planner data. */ }
  if (!storage) {
    if (saved) pendingColors.delete(key); else pendingColors.set(key, color);
    // Native storage events do not fire in the document that performed the write.
    notify();
  }
  return saved;
}

const onStorage = (event: StorageEvent) => {
  if (event.key !== null && !event.key.startsWith(PROJECT_COLOR_STORAGE_PREFIX)) return;
  try { if (event.storageArea && event.storageArea !== window.localStorage) return; } catch { return; }
  if (event.key === null) pendingColors.clear(); else pendingColors.delete(event.key);
  notify();
};

/** One shared native listener, plus explicit same-document notifications. */
export function subscribeProjectColors(listener: () => void): () => void {
  if (listeners.size === 0 && typeof window !== 'undefined') window.addEventListener('storage', onStorage);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && typeof window !== 'undefined') window.removeEventListener('storage', onStorage);
  };
}

export function previewProjects(projects: readonly Project[], activeId: string, showAll: boolean): Project[] {
  if (showAll || projects.length <= PROJECT_PREVIEW_COUNT) return [...projects];
  const preview = projects.slice(0, PROJECT_PREVIEW_COUNT);
  const active = projects.find((project) => project.id === activeId);
  if (active && !preview.some((project) => project.id === activeId)) preview[PROJECT_PREVIEW_COUNT - 1] = active;
  return preview;
}

export function filterProjects(projects: readonly Project[], query: string): Project[] {
  const normalized = query.trim().toLowerCase();
  return normalized ? projects.filter((project) => project.name.toLowerCase().includes(normalized)) : [...projects];
}
