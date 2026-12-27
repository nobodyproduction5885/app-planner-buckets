/** Export entry point. Scoped exchange contracts remain separate from full workspace backups. */
import type { PlannerDataV2 } from '../types/v2';
import { isValidPlannerDataV2 } from '../types/validators';
import { buildRawPlannerDataExport as buildBaseBackup, type RawPlannerExportScope } from './plannerExportCore';

export * from './plannerExportCore';

export const buildRawPlannerDataExport = (data: PlannerDataV2, scope: RawPlannerExportScope): PlannerDataV2 => {
  if (!isValidPlannerDataV2(data)) throw new Error('Cannot export invalid planner or workspace data.');
  const result = buildBaseBackup(data, scope);
  if (data.workspace !== undefined) {
    result.workspace = JSON.parse(JSON.stringify(data.workspace)) as NonNullable<PlannerDataV2['workspace']>;
  }
  if (!isValidPlannerDataV2(result)) throw new Error('Full workspace backup failed validation.');
  return result;
};
