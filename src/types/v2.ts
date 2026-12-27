/**
 * v2 Domain Schema: Explicit types for next-generation planner data model.
 * Preserves v1 types separately; does not mutate v1 interfaces.
 */
import type { WorkspaceHierarchyV1 } from './workspace';

/** v2 Schema version constant. */
export const PLANNER_DATA_V2_VERSION = 2 as const;

/** Priority level: 0 (none), 1 (low), 2 (medium), 3 (high). */
export type Priority = 0 | 1 | 2 | 3;

/** Normalized resource tag: lowercase, trimmed, non-empty string. */
export type ResourceTag = string & { readonly __brand: 'ResourceTag' };

export const createResourceTag = (tag: string): ResourceTag => {
    const normalized = tag.trim().toLowerCase();
    if (!normalized) throw new Error('Resource tag cannot be empty');
    return normalized as ResourceTag;
};

/**
 * The existing v2 Project is a planner board. Higher-level projects belong to
 * the optional workspace extension; existing entity IDs and ownership stay intact.
 */
export interface Project {
    id: string;
    name: string;
    description: string;
    priority: Priority;
    pinned: boolean;
    createdAt: string;
    updatedAt: string;
}

export interface BucketTemplate {
    id: string;
    name: string;
    description: string;
    active: boolean;
    createdAt: string;
    updatedAt: string;
}

export interface BucketTemplateDefinition {
    id: string;
    templateId: string;
    name: string;
    description: string;
    priority: Priority;
    defaultActive: boolean;
    position: number;
    createdAt: string;
    updatedAt: string;
}

export interface BucketV2 {
    id: string;
    projectId: string;
    name: string;
    description: string;
    templateDefinitionId: string | null;
    priority: Priority;
    pinned: boolean;
    createdAt: string;
    updatedAt: string;
}

export interface PlannerTaskV2 {
    id: string;
    projectId: string;
    bucketId: string | null;
    title: string;
    description: string;
    priority: Priority;
    resourceTags: ResourceTag[];
    pinned: boolean;
    completed: boolean;
    archivedAt: string | null;
    createdAt: string;
    updatedAt: string;
}

/** Full snapshots include optional hierarchy/links; old v2 snapshots remain valid. */
export interface PlannerDataV2 {
    version: typeof PLANNER_DATA_V2_VERSION;
    projects: Project[];
    buckets: BucketV2[];
    tasks: PlannerTaskV2[];
    templates: BucketTemplate[];
    templateDefinitions: BucketTemplateDefinition[];
    workspace?: WorkspaceHierarchyV1;
}

export const DEFAULT_PROJECT_ID = 'project-default' as const;
export const MIGRATION_FALLBACK_TIMESTAMP = '1970-01-01T00:00:00.000Z' as const;

/** No hierarchy is created implicitly when loading an old planner. */
export const createInitialPlannerDataV2 = (createdAt: string = MIGRATION_FALLBACK_TIMESTAMP): PlannerDataV2 => ({
    version: PLANNER_DATA_V2_VERSION,
    projects: [{
        id: DEFAULT_PROJECT_ID,
        name: 'My Planner',
        description: 'Default project for all tasks',
        priority: 0,
        pinned: true,
        createdAt,
        updatedAt: createdAt,
    }],
    buckets: [],
    tasks: [],
    templates: [],
    templateDefinitions: [],
});
