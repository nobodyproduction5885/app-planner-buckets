import type { PlannerDataV2 } from '../types/v2';
import { isValidPlannerDataV2 } from '../types/validators';
import {
  importPlannerProject as importCore,
  type ParsedPlannerProjectImport,
  type PlannerProjectImportOptions,
  type PlannerProjectImportResult,
} from './plannerProjectImportCore';

export * from './plannerProjectImportCore';

/** Importing one planner must not erase unrelated workspace membership or links. */
export const importPlannerProject = (
  current: PlannerDataV2,
  parsed: ParsedPlannerProjectImport,
  options: PlannerProjectImportOptions,
): PlannerProjectImportResult => {
  if (!options || typeof options.createUniqueId !== 'function') {
    throw new Error('Project import requires an ID generator.');
  }
  const reserved = new Set([
    ...(current.workspace?.groups.map((entry) => entry.id) ?? []),
    ...(current.workspace?.taskLinks.map((entry) => entry.id) ?? []),
    ...(parsed.data.workspace?.groups.map((entry) => entry.id) ?? []),
    ...(parsed.data.workspace?.taskLinks.map((entry) => entry.id) ?? []),
  ]);
  const result = importCore(current, parsed, {
    ...options,
    createUniqueId: () => {
      for (let attempt = 0; attempt < 100; attempt += 1) {
        const id = options.createUniqueId();
        if (!reserved.has(id)) return id;
      }
      throw new Error('Project import could not allocate an ID outside the workspace namespace.');
    },
  });
  if (current.workspace !== undefined) result.data = { ...result.data, workspace: current.workspace };
  if (!isValidPlannerDataV2(result.data)) throw new Error('Project import would damage workspace integrity.');
  return result;
};
