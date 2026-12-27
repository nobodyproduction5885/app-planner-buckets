export const TEMPLATE_TIPS_STORAGE_KEY = 'planner-buckets:ui:template-tips:v1';

export type StarterTemplateId =
  | 'simple-work-board'
  | 'personal-weekly-plan'
  | 'project-launch';

export interface StarterTemplateTask {
  title: string;
  description: string;
  bucketName: string | null;
}

export interface StarterTemplateRecipe {
  id: StarterTemplateId;
  name: string;
  description: string;
  buckets: readonly string[];
  tasks: readonly StarterTemplateTask[];
}

export const STARTER_TEMPLATE_RECIPES: readonly StarterTemplateRecipe[] = [
  {
    id: 'simple-work-board',
    name: 'Simple Work Board',
    description: 'A general-purpose flow for collecting, choosing, doing, and finishing work.',
    buckets: ['Backlog', 'Ready', 'In Progress', 'Blocked', 'Done'],
    tasks: [
      {
        title: 'Capture incoming work',
        description: 'Add new work here before deciding when to do it.',
        bucketName: 'Backlog',
      },
      {
        title: 'Pick the next priority',
        description: 'Move one clear next item into Ready.',
        bucketName: 'Ready',
      },
    ],
  },
  {
    id: 'personal-weekly-plan',
    name: 'Personal Weekly Plan',
    description: 'A lightweight weekly view that separates intake, current focus, and waiting.',
    buckets: ['Inbox', 'This Week', 'Today', 'Waiting', 'Completed'],
    tasks: [
      {
        title: 'Review this week',
        description: 'Choose the outcomes that matter this week.',
        bucketName: 'This Week',
      },
      {
        title: 'Choose today’s focus',
        description: 'Keep Today small enough to finish.',
        bucketName: 'Today',
      },
    ],
  },
  {
    id: 'project-launch',
    name: 'Project Launch',
    description: 'A staged flow for taking a project from idea through launch and follow-up.',
    buckets: ['Ideas', 'Planning', 'Build', 'Review', 'Launch', 'Follow-up'],
    tasks: [
      {
        title: 'Define the launch outcome',
        description: 'Write the concrete result this launch should achieve.',
        bucketName: 'Planning',
      },
      {
        title: 'Prepare the review checklist',
        description: 'List what must be verified before launch.',
        bucketName: 'Review',
      },
    ],
  },
];

export const getStarterTemplateRecipe = (
  starterId: StarterTemplateId,
): StarterTemplateRecipe => (
  STARTER_TEMPLATE_RECIPES.find((recipe) => recipe.id === starterId)
  ?? STARTER_TEMPLATE_RECIPES[0]
);

export const loadTemplateTipsPreference = (
  storage?: Pick<Storage, 'getItem'>,
): boolean => {
  try {
    return (storage ?? window.localStorage).getItem(TEMPLATE_TIPS_STORAGE_KEY) !== 'false';
  } catch {
    // Tips are optional presentation state; unavailable storage must not block planning.
    return true;
  }
};

export const saveTemplateTipsPreference = (
  storage: Pick<Storage, 'setItem'> | undefined,
  showTips: boolean,
): boolean => {
  try {
    (storage ?? window.localStorage).setItem(TEMPLATE_TIPS_STORAGE_KEY, String(showTips));
    return true;
  } catch {
    return false;
  }
};

const normalizeProjectName = (name: string): string => name.trim().toLocaleLowerCase();
const PROJECT_NAME_MAX_LENGTH = 80;

export const resolveStarterProjectName = (
  requestedName: string,
  fallbackName: string,
  existingNames: readonly string[],
): string => {
  const requestedBase = requestedName.trim() || fallbackName.trim() || 'Starter Project';
  const base = requestedBase.slice(0, PROJECT_NAME_MAX_LENGTH).trimEnd() || 'Starter Project';
  const existing = new Set(existingNames.map(normalizeProjectName));

  if (!existing.has(normalizeProjectName(base))) return base;

  for (let ordinal = 2; ordinal < 10_000; ordinal += 1) {
    const suffix = ` (${ordinal})`;
    const stem = base.slice(0, PROJECT_NAME_MAX_LENGTH - suffix.length).trimEnd();
    const candidate = `${stem || 'Starter'}${suffix}`;
    if (!existing.has(normalizeProjectName(candidate))) return candidate;
  }

  throw new Error('Unable to resolve a unique starter project name.');
};
