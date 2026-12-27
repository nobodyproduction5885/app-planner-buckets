import { useId, useState } from 'react';
import { defaultProjectColor, PROJECT_COLORS, saveProjectColor, type ProjectColor } from '../services/projectAppearance';
import { useProjectColorPreferences } from '../hooks/useProjectColors';
import { useWorkspaceView } from './WorkspaceContext';

export function WorkspaceColorSettings({ id, name }: { id: string; name: string }) {
  const view = useWorkspaceView();
  const inputName = useId();
  const selected = useProjectColorPreferences([id]).get(id) ?? null;
  const [message, setMessage] = useState<string | null>(null);
  const color = selected ?? defaultProjectColor(id);
  const choose = (value: ProjectColor | null) => {
    setMessage(saveProjectColor(id, value) ? 'Accent saved for this profile.' : 'Accent changed for this session only; preference storage is unavailable.');
  };
  if (view?.route.kind === 'planner') return <p className="workspace-helper">Choose this planner’s accent with Project color in the Planners sidebar.</p>;
  return <details className="project-color-settings">
    <summary><span className="project-color-dot" data-project-color={color} aria-hidden="true" />Color for {name}</summary>
    <fieldset className="project-color-picker"><legend>Local display accent</legend>
      <label className="project-color-option project-color-auto"><input type="radio" name={inputName} checked={selected === null} onChange={() => choose(null)} /><span>Automatic</span></label>
      {PROJECT_COLORS.map((entry) => <label key={entry.id} className="project-color-option" data-project-color={entry.id}>
        <input type="radio" name={inputName} checked={selected === entry.id} onChange={() => choose(entry.id)} /><span className="project-color-dot" aria-hidden="true" /><span>{entry.label}</span>
      </label>)}
    </fieldset>
    <p className="workspace-helper">Per-profile preference, not priority or GitHub status. JSON backups do not include these accent preferences.</p>
    {message ? <p className="workspace-helper" role="status">{message}</p> : null}
  </details>;
}
