import { useId } from 'react';
import { normalizeResourceTags } from '../types/migration';
import type { PlannerTaskV2, Priority } from '../types/v2';
import './taskPlanning.css';

export const priorityNames = ['None', 'Low', 'Medium', 'High'] as const;
export type TaskPlanning = Pick<PlannerTaskV2, 'priority' | 'resourceTags'>;

export const planningDraft = (task?: Partial<TaskPlanning> | null) => ({
  priority: task?.priority ?? 0,
  resourceTags: task?.resourceTags ?? [],
  pendingTag: '',
});

type Draft = ReturnType<typeof planningDraft>;

// Commit a pending tag on Save too. Existing tags may themselves contain commas.
export const planningValues = (draft: Draft): TaskPlanning => ({
  priority: draft.priority,
  resourceTags: normalizeResourceTags([...draft.resourceTags, draft.pendingTag]),
});

export function TaskPlanningFields({ value, onChange }: { value: Draft; onChange: (next: Draft) => void }) {
  const helpId = useId();
  const handleAdd = () => onChange({ ...planningValues(value), pendingTag: '' });
  return (
    <div className="task-planning-fields">
      <label>Priority
        <select value={value.priority} onChange={event => onChange({ ...value, priority: Number(event.target.value) as Priority })}>
          {priorityNames.map((label, index) => <option key={label} value={index}>{label}</option>)}
        </select>
      </label>
      <div>
        <label>Resource tag
          <input value={value.pendingTag} aria-describedby={helpId}
            onChange={event => onChange({ ...value, pendingTag: event.target.value })}
            onKeyDown={event => {
              if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
              event.preventDefault();
              if (value.pendingTag.trim()) handleAdd();
            }} />
        </label>
        <small id={helpId}>Press Enter to add a tag. Saving also adds the current tag.</small>
      </div>
      <button type="button" className="secondary-button" disabled={!value.pendingTag.trim()} onClick={handleAdd}>Add tag</button>
      {value.resourceTags.length > 0 && <div className="task-planning-tags">
        {value.resourceTags.map(tag => (
          <button type="button" className="secondary-button" key={tag} aria-label={'Remove tag ' + tag}
            onClick={() => onChange({ ...value, resourceTags: value.resourceTags.filter(item => item !== tag) })}>
            {tag} ×
          </button>
        ))}
      </div>}
    </div>
  );
}
