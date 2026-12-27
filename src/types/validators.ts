/** Canonical validation entry point: legacy domain contracts plus the optional workspace extension. */
import type { PlannerDataV2 } from './v2';
import * as base from './validatorsCore';
import { isValidWorkspace } from '../services/workspaceModel';

export * from './validatorsCore';

export const isPlannerDataV2Shape = (value: unknown): value is PlannerDataV2 => {
  if (!base.isPlannerDataV2Shape(value)) return false;
  return value.workspace === undefined || isValidWorkspace(value.workspace, value);
};

export const validatePlannerDataV2Integrity = (data: PlannerDataV2): void => {
  base.validatePlannerDataV2Integrity(data);
  if (data.workspace !== undefined && !isValidWorkspace(data.workspace, data)) {
    throw new Error('Workspace hierarchy or task references are invalid.');
  }
};

export const isValidPlannerDataV2 = (value: unknown): boolean => {
  if (!isPlannerDataV2Shape(value)) return false;
  try {
    validatePlannerDataV2Integrity(value);
    return true;
  } catch {
    return false;
  }
};
