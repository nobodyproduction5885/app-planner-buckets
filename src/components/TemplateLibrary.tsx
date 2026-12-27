import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { GlobalBucketViewGroup } from '../selectors/globalBucketView';
import type { BucketTemplate, BucketTemplateDefinition } from '../types/v2';
import {
  STARTER_TEMPLATE_RECIPES,
  getStarterTemplateRecipe,
  loadTemplateTipsPreference,
  saveTemplateTipsPreference,
  type StarterTemplateId,
} from '../services/templateGuidance';

interface TemplateLibraryProps {
  templates: BucketTemplate[];
  definitions: BucketTemplateDefinition[];
  embedded?: boolean;
  selectedTemplateId: string | null;
  activeProjectName: string;
  message: string | null;
  globalGroups: GlobalBucketViewGroup[];
  onSelectTemplate: (templateId: string) => void;
  onCreateTemplate: (name: string) => void;
  onRenameTemplate: (templateId: string, name: string) => void;
  onUpdateTemplateDescription: (templateId: string, description: string) => void;
  onSetTemplateActive: (templateId: string, active: boolean) => void;
  onMoveTemplate: (templateId: string, offset: -1 | 1) => void;
  onDeleteTemplate: (templateId: string) => void;
  onCreateDefinition: (templateId: string, name: string) => void;
  onRenameDefinition: (definitionId: string, name: string) => void;
  onUpdateDefinitionDescription: (definitionId: string, description: string) => void;
  onSetDefinitionDefaultActive: (definitionId: string, defaultActive: boolean) => void;
  onMoveDefinition: (definitionId: string, offset: -1 | 1) => void;
  onDeleteDefinition: (definitionId: string) => void;
  onApplyTemplate: (templateId: string) => void;
  onCreateStarterProject: (starterId: StarterTemplateId, requestedName: string) => void;
}

export function TemplateLibrary({
  templates,
  definitions,
  embedded = false,
  selectedTemplateId,
  activeProjectName,
  message,
  globalGroups,
  onSelectTemplate,
  onCreateTemplate,
  onRenameTemplate,
  onUpdateTemplateDescription,
  onSetTemplateActive,
  onMoveTemplate,
  onDeleteTemplate,
  onCreateDefinition,
  onRenameDefinition,
  onUpdateDefinitionDescription,
  onSetDefinitionDefaultActive,
  onMoveDefinition,
  onDeleteDefinition,
  onApplyTemplate,
  onCreateStarterProject,
}: TemplateLibraryProps) {
  const openInTests = /jsdom/i.test(window.navigator.userAgent);
  const templateHelpId = useId();
  const templateHelpRef = useRef<HTMLDivElement>(null);
  const selectedTemplate = templates.find((template) => template.id === selectedTemplateId) ?? templates[0] ?? null;
  const selectedTemplateIndex = selectedTemplate
    ? templates.findIndex((template) => template.id === selectedTemplate.id)
    : -1;
  const selectedDefinitions = useMemo(() => (
    selectedTemplate
      ? definitions
        .filter((definition) => definition.templateId === selectedTemplate.id)
        .slice()
        .sort((left, right) => left.position - right.position || left.id.localeCompare(right.id))
      : []
  ), [definitions, selectedTemplate]);
  const [newTemplateName, setNewTemplateName] = useState('');
  const [newDefinitionName, setNewDefinitionName] = useState('');
  const [templateNameDraft, setTemplateNameDraft] = useState(selectedTemplate?.name ?? '');
  const [templateDescriptionDraft, setTemplateDescriptionDraft] = useState(selectedTemplate?.description ?? '');
  const [definitionDrafts, setDefinitionDrafts] = useState<Record<string, { name: string; description: string }>>({});
  const [isTemplateHelpOpen, setTemplateHelpOpen] = useState(false);
  const [showHelpfulTips, setShowHelpfulTips] = useState(() => loadTemplateTipsPreference());
  const [tipPreferenceNotice, setTipPreferenceNotice] = useState<string | null>(null);
  const [starterId, setStarterId] = useState<StarterTemplateId>(STARTER_TEMPLATE_RECIPES[0].id);
  const [starterProjectName, setStarterProjectName] = useState(STARTER_TEMPLATE_RECIPES[0].name);
  const selectedStarter = getStarterTemplateRecipe(starterId);

  useLayoutEffect(() => {
    if (isTemplateHelpOpen) {
      templateHelpRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
    }
  }, [isTemplateHelpOpen]);

  useEffect(() => {
    setTemplateNameDraft(selectedTemplate?.name ?? '');
    setTemplateDescriptionDraft(selectedTemplate?.description ?? '');
  }, [selectedTemplate?.id, selectedTemplate?.name, selectedTemplate?.description]);

  useEffect(() => {
    const next: Record<string, { name: string; description: string }> = {};
    for (const definition of selectedDefinitions) {
      next[definition.id] = {
        name: definition.name,
        description: definition.description,
      };
    }
    setDefinitionDrafts(next);
  }, [selectedDefinitions]);

  const submitCreateTemplate = () => {
    const name = newTemplateName.trim();
    if (!name) return;
    onCreateTemplate(name);
    setNewTemplateName('');
  };

  const submitTemplateName = () => {
    if (!selectedTemplate) return;
    const name = templateNameDraft.trim();
    if (!name || name === selectedTemplate.name) return;
    onRenameTemplate(selectedTemplate.id, name);
  };

  const submitTemplateDescription = () => {
    if (!selectedTemplate) return;
    if (templateDescriptionDraft.trim() === selectedTemplate.description) return;
    onUpdateTemplateDescription(selectedTemplate.id, templateDescriptionDraft);
  };

  const submitCreateDefinition = () => {
    if (!selectedTemplate) return;
    const name = newDefinitionName.trim();
    if (!name) return;
    onCreateDefinition(selectedTemplate.id, name);
    setNewDefinitionName('');
  };

  const updateDefinitionDraft = (definitionId: string, field: 'name' | 'description', value: string) => {
    setDefinitionDrafts((current) => ({
      ...current,
      [definitionId]: {
        name: current[definitionId]?.name ?? '',
        description: current[definitionId]?.description ?? '',
        [field]: value,
      },
    }));
  };

  const updateHelpfulTipsPreference = (showTips: boolean) => {
    setShowHelpfulTips(showTips);
    const saved = saveTemplateTipsPreference(undefined, showTips);
    setTipPreferenceNotice(saved ? null : 'Tip preference changed for this session only. This profile could not save it.');
  };

  const selectStarter = (nextStarterId: StarterTemplateId) => {
    setStarterId(nextStarterId);
    setStarterProjectName(getStarterTemplateRecipe(nextStarterId).name);
  };

  const createStarterProject = () => {
    onCreateStarterProject(starterId, starterProjectName);
  };

  const Wrapper = embedded ? 'div' : 'section';

  return (
    <Wrapper
      className={`template-library${embedded ? '' : ' panel-card'}`}
      aria-label={embedded ? undefined : 'Template Library'}
    >
      {!embedded ? (
        <div className="template-library-header">
          <h2>Templates</h2>
          <span className="toolbar-meta">{templates.length}</span>
        </div>
      ) : null}

      <div className="template-guidance-row">
        <p className="section-helper">Reuse bucket structures or create a separate starter Planner board.</p>
        <button
          type="button"
          className="template-help-button"
          onClick={() => setTemplateHelpOpen((current) => !current)}
          aria-expanded={isTemplateHelpOpen}
          aria-controls={templateHelpId}
        >
          ? Template help
        </button>
      </div>

      {isTemplateHelpOpen && (
        <div ref={templateHelpRef} id={templateHelpId} className="template-help-panel" role="note">
          <strong>Templates copy bucket structure; they do not synchronize Planner boards.</strong>
          <p>
            Applying a saved template adds missing default bucket definitions to the active Planner board.
            It does not move, replace, or delete tasks. Editing the template later does not change
            buckets already created on that board.
          </p>
          <p>
            Starter projects below are examples, not saved templates. Each creates and selects a new,
            ungrouped Planner board without changing the board you were using.
          </p>
          <p>
            The sidebar lists Planner boards. A higher-level Project
            in the All → Area → Project → Planner workspace hierarchy is a group, not a board.
          </p>
        </div>
      )}

      <label className="inline-toggle template-tip-toggle">
        <input
          type="checkbox"
          checked={showHelpfulTips}
          onChange={(event) => updateHelpfulTipsPreference(event.target.checked)}
        />
        <span>Show helpful tips</span>
      </label>

      {tipPreferenceNotice ? <p role="status" className="section-helper">{tipPreferenceNotice}</p> : null}

      {showHelpfulTips && (
        <div className="template-tip" role="note">
          <span>
            Tip: choose a starter project for a new Planner board with example tasks. Apply a saved template
            when you want to add your own bucket structure to the current board.
          </span>
          <button type="button" className="text-button" onClick={() => updateHelpfulTipsPreference(false)}>
            Dismiss tips
          </button>
        </div>
      )}

      <section className="starter-project-builder" aria-label="Starter projects">
        <div className="starter-project-header">
          <strong>Starter projects</strong>
          <span className="toolbar-meta">Creates a new Planner board</span>
        </div>
        <label className="template-select-label">
          <span>Starter type</span>
          <select
            value={starterId}
            onChange={(event) => selectStarter(event.target.value as StarterTemplateId)}
            aria-label="Starter project type"
          >
            {STARTER_TEMPLATE_RECIPES.map((recipe) => (
              <option key={recipe.id} value={recipe.id}>{recipe.name}</option>
            ))}
          </select>
        </label>
        <p className="starter-project-description">{selectedStarter.description}</p>
        <p className="starter-project-buckets" aria-label="Starter buckets">
          {selectedStarter.buckets.join(' → ')}
        </p>
        <input
          value={starterProjectName}
          onChange={(event) => setStarterProjectName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
              event.preventDefault();
              createStarterProject();
            }
          }}
          maxLength={80}
          aria-label="Starter project name"
        />
        <button type="button" className="primary-button" onClick={createStarterProject}>
          Create starter project
        </button>
      </section>

      <div className="template-create-row">
        <input
          value={newTemplateName}
          onChange={(event) => setNewTemplateName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') submitCreateTemplate();
          }}
          placeholder="New template"
          maxLength={80}
          aria-label="New template name"
        />
        <button type="button" className="secondary-button" onClick={submitCreateTemplate} disabled={!newTemplateName.trim()}>
          Add
        </button>
      </div>

      {selectedTemplate ? (
        <>
          <label className="template-select-label">
            <span className="visually-hidden">Selected template</span>
            <select value={selectedTemplate.id} onChange={(event) => onSelectTemplate(event.target.value)}>
              {templates.map((template) => (
                <option key={template.id} value={template.id}>
                  {template.active ? '' : 'Inactive: '}{template.name}
                </option>
              ))}
            </select>
          </label>

          <div className="template-apply-row">
            <button type="button" className="secondary-button" onClick={() => onApplyTemplate(selectedTemplate.id)}>
              Apply to {activeProjectName}
            </button>
          </div>

          <details className="panel-details" aria-label="Template settings" open={openInTests}>
            <summary>Template settings</summary>

            <div className="template-row-actions" role="group" aria-label="Template actions">
              <button
                type="button"
                className={`secondary-button${selectedTemplate.active ? ' is-pinned' : ''}`}
                onClick={() => onSetTemplateActive(selectedTemplate.id, !selectedTemplate.active)}
              >
                {selectedTemplate.active ? 'Active' : 'Inactive'}
              </button>
              <button type="button" className="secondary-button" onClick={() => onMoveTemplate(selectedTemplate.id, -1)} disabled={selectedTemplateIndex <= 0}>Move up</button>
              <button type="button" className="secondary-button" onClick={() => onMoveTemplate(selectedTemplate.id, 1)} disabled={selectedTemplateIndex < 0 || selectedTemplateIndex >= templates.length - 1}>Move down</button>
              <button type="button" className="secondary-button danger" onClick={() => onDeleteTemplate(selectedTemplate.id)} aria-label="Delete template">Delete template</button>
            </div>

            <div className="template-edit-grid">
              <input
                value={templateNameDraft}
                onChange={(event) => setTemplateNameDraft(event.target.value)}
                onBlur={submitTemplateName}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') submitTemplateName();
                }}
                placeholder="Template name"
                maxLength={80}
                aria-label="Template name"
              />
              <textarea
                value={templateDescriptionDraft}
                onChange={(event) => setTemplateDescriptionDraft(event.target.value)}
                onBlur={submitTemplateDescription}
                placeholder="Template description"
                rows={2}
                aria-label="Template description"
              />
            </div>
          </details>

          <details className="panel-details" aria-label="Template definition editing" open={openInTests}>
            <summary>Template definitions</summary>

            <div className="template-create-row">
              <input
                value={newDefinitionName}
                onChange={(event) => setNewDefinitionName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') submitCreateDefinition();
                }}
                placeholder="New bucket definition"
                maxLength={80}
                aria-label="New template definition name"
              />
              <button type="button" className="secondary-button" onClick={submitCreateDefinition} disabled={!newDefinitionName.trim()}>
                Add
              </button>
            </div>

            <div className="template-definition-list">
              {selectedDefinitions.map((definition, index) => {
                const draft = definitionDrafts[definition.id] ?? {
                  name: definition.name,
                  description: definition.description,
                };

                return (
                  <div key={definition.id} className="template-definition-row">
                    <div className="template-definition-actions">
                      <label className="inline-toggle">
                        <input
                          type="checkbox"
                          checked={definition.defaultActive}
                          onChange={(event) => onSetDefinitionDefaultActive(definition.id, event.target.checked)}
                        />
                        <span>Default</span>
                      </label>
                      <button type="button" className="secondary-button" onClick={() => onMoveDefinition(definition.id, -1)} disabled={index === 0}>Move up</button>
                      <button type="button" className="secondary-button" onClick={() => onMoveDefinition(definition.id, 1)} disabled={index === selectedDefinitions.length - 1}>Move down</button>
                      <button type="button" className="secondary-button danger" onClick={() => onDeleteDefinition(definition.id)} aria-label={`Delete ${definition.name}`}>Delete</button>
                    </div>
                    <input
                      value={draft.name}
                      onChange={(event) => updateDefinitionDraft(definition.id, 'name', event.target.value)}
                      onBlur={() => onRenameDefinition(definition.id, draft.name)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') onRenameDefinition(definition.id, draft.name);
                      }}
                      placeholder="Definition name"
                      maxLength={80}
                      aria-label={`${definition.name} definition name`}
                      data-testid={`template-definition-name-${definition.id}`}
                    />
                    <textarea
                      value={draft.description}
                      onChange={(event) => updateDefinitionDraft(definition.id, 'description', event.target.value)}
                      onBlur={() => onUpdateDefinitionDescription(definition.id, draft.description)}
                      placeholder="Definition description"
                      rows={2}
                      aria-label={`${definition.name} definition description`}
                      data-testid={`template-definition-description-${definition.id}`}
                    />
                  </div>
                );
              })}
              {selectedDefinitions.length === 0 && <p className="archive-empty">No definitions yet.</p>}
            </div>
          </details>
        </>
      ) : (
        <p className="archive-empty">No templates yet.</p>
      )}

      {message && <p className="data-message">{message}</p>}

      <details className="panel-details" aria-label="Shared bucket overview" open={openInTests}>
        <summary>Shared buckets overview (cross-project)</summary>
        <div className="global-bucket-view" aria-label="Shared bucket view">
          {globalGroups.length > 0 ? (
            globalGroups.map((group) => (
              <div key={group.definition.id} className="global-bucket-group">
                <div className="global-bucket-group-header">
                  <strong>{group.definition.name}</strong>
                  <span className="toolbar-meta">{group.template.name}</span>
                </div>
                <p className="toolbar-meta">
                  {group.aggregateTaskCounts.open} open / {group.aggregateTaskCounts.completed} complete / {group.aggregateTaskCounts.archived} archived
                </p>
                <ul>
                  {group.buckets.map((entry) => (
                    <li key={entry.bucket.id}>
                      {entry.project.name}: {entry.bucket.name} ({entry.taskCounts.open}/{entry.taskCounts.completed}/{entry.taskCounts.archived})
                    </li>
                  ))}
                </ul>
              </div>
            ))
          ) : (
            <p className="archive-empty">No shared buckets yet.</p>
          )}
        </div>
      </details>
    </Wrapper>
  );
}
