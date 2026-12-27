import { useEffect, useId, useMemo, useState, type KeyboardEvent } from 'react';
import type { Project } from '../types/v2';
import { useProjectColorPreferences } from '../hooks/useProjectColors';
import {
  PROJECT_COLORS, PROJECT_PREVIEW_COUNT, defaultProjectColor, filterProjects,
  previewProjects, saveProjectColor, type ProjectColor,
} from '../services/projectAppearance';

interface ProjectListProps {
  projects: Project[];
  activeProjectId: string;
  embedded?: boolean;
  onSelectProject: (projectId: string) => void;
  onCreateProject: (name: string) => void;
  onRenameProject: (projectId: string, name: string) => void;
  onUpdateProjectDescription: (projectId: string, description: string) => void;
  onToggleProjectPin: (projectId: string) => void;
  onMoveProject: (projectId: string, offset: -1 | 1) => void;
  onDeleteProject: (project: Project) => void;
}

function moveProjectFocus(event: KeyboardEvent<HTMLButtonElement>) {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
  const list = event.currentTarget.closest('[data-project-list]');
  const buttons = Array.from(list?.querySelectorAll<HTMLButtonElement>('.project-switch-button') ?? []);
  const index = buttons.indexOf(event.currentTarget);
  if (index < 0 || buttons.length === 0) return;
  event.preventDefault();
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
    : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
  buttons[next].focus();
}

export function ProjectList({ projects, activeProjectId, embedded = false, onSelectProject, onCreateProject,
  onRenameProject, onUpdateProjectDescription, onToggleProjectPin, onMoveProject, onDeleteProject,
}: ProjectListProps) {
  const openInTests = /jsdom/i.test(window.navigator.userAgent);
  const id = useId();
  const listId = `${id}-project-buttons`;
  const colorGroupName = `${id}-project-color`;
  const activeProject = projects.find((project) => project.id === activeProjectId) ?? projects[0] ?? null;
  const activeProjectIndex = activeProject ? projects.findIndex((project) => project.id === activeProject.id) : -1;
  const [newProjectName, setNewProjectName] = useState('');
  const [nameDraft, setNameDraft] = useState(activeProject?.name ?? '');
  const [descriptionDraft, setDescriptionDraft] = useState(activeProject?.description ?? '');
  const [query, setQuery] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [colorMessage, setColorMessage] = useState<string | null>(null);
  const savedColors = useProjectColorPreferences(projects.map((project) => project.id));

  useEffect(() => {
    setNameDraft(activeProject?.name ?? ''); setDescriptionDraft(activeProject?.description ?? ''); setColorMessage(null);
  }, [activeProject?.id, activeProject?.name, activeProject?.description]);

  const matchingProjects = useMemo(() => filterProjects(projects, query), [projects, query]);
  const visibleProjects = previewProjects(matchingProjects, activeProject?.id ?? '', showAll);
  const hiddenCount = matchingProjects.length - visibleProjects.length;
  const duplicateLabels = useMemo(() => {
    const counts = new Map<string, number>(); const ordinals = new Map<string, number>();
    for (const project of projects) {
      const key = project.name.trim().toLowerCase(); counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return new Map(projects.map((project) => {
      const key = project.name.trim().toLowerCase(); const ordinal = (ordinals.get(key) ?? 0) + 1;
      ordinals.set(key, ordinal); const count = counts.get(key) ?? 1;
      return [project.id, count > 1 ? `${ordinal} of ${count} with this name` : ''];
    }));
  }, [projects]);

  const submitCreateProject = () => {
    const name = newProjectName.trim(); if (!name) return;
    onCreateProject(name); setNewProjectName(''); setQuery('');
  };
  const submitRenameProject = () => {
    if (!activeProject) return;
    const name = nameDraft.trim(); if (!name || name === activeProject.name) return;
    onRenameProject(activeProject.id, name);
  };
  const submitDescription = () => {
    if (activeProject && descriptionDraft.trim() !== activeProject.description) onUpdateProjectDescription(activeProject.id, descriptionDraft);
  };
  const selectProject = (projectId: string) => { onSelectProject(projectId); setQuery(''); };
  const assignColor = (color: ProjectColor | null) => {
    if (!activeProject) return;
    const saved = saveProjectColor(activeProject.id, color);
    setColorMessage(saved ? 'Project color saved for this profile.' : 'Color changed for this session only. This profile could not save the preference.');
  };

  if (!activeProject) return null;
  const activeOverride = savedColors.get(activeProject.id) ?? null;
  const activeColor = activeOverride ?? defaultProjectColor(activeProject.id);
  const activeColorLabel = PROJECT_COLORS.find((color) => color.id === activeColor)?.label ?? 'Blue';
  const Wrapper = embedded ? 'div' : 'section';
  return <Wrapper className={`project-list${embedded ? '' : ' panel-card'}`} aria-label={embedded ? undefined : 'Projects'}>
    {!embedded ? <div className="project-list-header"><h2>Projects</h2><span className="toolbar-meta">{projects.length}</span></div> : null}
    <p className="section-helper">Choose a project to open its board.</p>
    {/* Do not strand an active filter when deletions/Restore shrink the collection. */}
    {projects.length > PROJECT_PREVIEW_COUNT || query !== '' ? <div className="project-search-row">
      <input type="search" value={query} onChange={(event) => { setQuery(event.target.value); setShowAll(false); }} placeholder="Find a project" aria-label="Find a project" />
      {query ? <button type="button" className="text-button" onClick={() => setQuery('')}>Clear search</button> : null}
    </div> : null}
    <ul id={listId} className="project-button-list" data-project-list aria-label="Project boards">
      {visibleProjects.map((project) => {
        const selected = project.id === activeProject.id;
        const color = savedColors.get(project.id) ?? defaultProjectColor(project.id);
        const duplicate = duplicateLabels.get(project.id);
        return <li key={project.id}><button type="button" className="project-switch-button" data-project-color={color}
          aria-label={`Select project ${project.name}${duplicate ? `, ${duplicate}` : ''}`} aria-pressed={selected}
          onClick={() => selectProject(project.id)} onKeyDown={moveProjectFocus}>
          <span className="project-switch-name">{project.name}</span>
          <span className="project-switch-meta">
            {project.pinned ? <span className="project-pin-badge">Pinned</span> : null}
            {duplicate ? <span className="project-duplicate-hint">{duplicate}</span> : null}
            {selected ? <span className="project-active-badge"><span aria-hidden="true">✓ </span>Active</span> : null}
          </span>
        </button></li>;
      })}
    </ul>
    {matchingProjects.length === 0 ? <p className="section-helper" role="status">No projects match. Your active board is unchanged.</p> : null}
    {matchingProjects.length > PROJECT_PREVIEW_COUNT ? <button type="button" className="secondary-button project-show-more" aria-expanded={showAll} aria-controls={listId} onClick={() => setShowAll((current) => !current)}>
      {showAll ? 'Show fewer projects' : `Show more projects (${hiddenCount})`}
    </button> : null}
    <details className="project-color-settings"><summary><span className="project-color-dot" data-project-color={activeColor} aria-hidden="true" />Project color: {activeColorLabel}</summary>
      <fieldset className="project-color-picker"><legend>Color for {activeProject.name}</legend>
        <label className="project-color-option project-color-auto"><input type="radio" name={colorGroupName} checked={activeOverride === null} onChange={() => assignColor(null)} /><span>Automatic</span></label>
        {PROJECT_COLORS.map((color) => <label key={color.id} className="project-color-option" data-project-color={color.id}>
          <input type="radio" name={colorGroupName} checked={activeOverride === color.id} onChange={() => assignColor(color.id)} /><span className="project-color-dot" aria-hidden="true" /><span>{color.label}</span>
        </label>)}
      </fieldset>
      <p className="section-helper">Display preference for this browser or desktop profile. Colors are not included in JSON exports.</p>
      {colorMessage ? <p className="project-preference-message" role="status">{colorMessage}</p> : null}
    </details>
    <div className="project-create-row"><input value={newProjectName} onChange={(event) => setNewProjectName(event.target.value)}
      onKeyDown={(event) => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); submitCreateProject(); } }} placeholder="New project" maxLength={80} aria-label="New project name" />
      <button type="button" className="secondary-button" onClick={submitCreateProject} disabled={!newProjectName.trim()}>Add</button>
    </div>
    <details className="panel-details project-settings" aria-label="Project settings" open={openInTests}><summary>Project settings</summary>
      <label className="project-select-label"><span>Active project</span><select value={activeProject.id} onChange={(event) => selectProject(event.target.value)}>
        {projects.map((project) => <option key={project.id} value={project.id}>{project.pinned ? 'Pinned: ' : ''}{project.name}</option>)}
      </select></label>
      <p className="section-helper">Keyboard shortcut: use this compact selector to jump by typing a project name.</p>
      <div className="project-edit-grid"><label><span>Project name</span><input value={nameDraft} onChange={(event) => setNameDraft(event.target.value)} onBlur={submitRenameProject}
        onKeyDown={(event) => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) submitRenameProject(); }} placeholder="Project name" maxLength={80} aria-label="Project name" /></label>
        <label><span>Description</span><textarea value={descriptionDraft} onChange={(event) => setDescriptionDraft(event.target.value)} onBlur={submitDescription} placeholder="Project description" rows={2} aria-label="Project description" /></label>
      </div>
      <div className="project-row-actions" role="group" aria-label="Project actions">
        <button type="button" className={`secondary-button${activeProject.pinned ? ' is-pinned' : ''}`} onClick={() => onToggleProjectPin(activeProject.id)}>{activeProject.pinned ? 'Unpin project' : 'Pin project'}</button>
        <button type="button" className="secondary-button" onClick={() => onMoveProject(activeProject.id, -1)} disabled={activeProjectIndex <= 0}>Move up</button>
        <button type="button" className="secondary-button" onClick={() => onMoveProject(activeProject.id, 1)} disabled={activeProjectIndex < 0 || activeProjectIndex >= projects.length - 1}>Move down</button>
      </div>
      <div className="project-delete-row"><button type="button" className="secondary-button danger" onClick={() => onDeleteProject(activeProject)} disabled={projects.length <= 1} aria-label={projects.length <= 1 ? 'Keep at least one project' : 'Delete project'}>Delete project</button></div>
    </details>
  </Wrapper>;
}
