import { useCallback, useEffect, useMemo, useReducer, useSyncExternalStore } from 'react';
import { readProjectColor, subscribeProjectColors, type ProjectColor } from '../services/projectAppearance';

/** Primitive snapshot stays Object.is-stable until a requested preference changes. */
export function useProjectColorPreferences(ids: readonly string[]): ReadonlyMap<string, ProjectColor | null> {
  const identity = JSON.stringify(ids);
  const stableIds = useMemo(() => JSON.parse(identity) as string[], [identity]);
  const snapshot = useCallback(() => JSON.stringify(stableIds.map((id) => readProjectColor(id))), [stableIds]);
  const serialized = useSyncExternalStore(subscribeProjectColors, snapshot);
  return useMemo(() => {
    const colors = JSON.parse(serialized) as Array<ProjectColor | null>;
    return new Map<string, ProjectColor | null>(stableIds.map((id, index) => [id, colors[index] ?? null] as const));
  }, [stableIds, serialized]);
}

/** Refresh the non-memoized rollup/grid surfaces after a local accent edit. */
export function useProjectColorChanges(): void {
  const [, invalidate] = useReducer((value: number) => value + 1, 0);
  useEffect(() => subscribeProjectColors(invalidate), []);
}
