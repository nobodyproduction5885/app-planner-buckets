import { priorityNames, type TaskPlanning } from './TaskPlanningFields';
import type { DragEvent } from 'react';
import type { PlannerTask } from '../types';
import { TaskSelectionCheckbox } from './SelectionControls';
import { TaskWorkspaceLinks } from '../workspace/TaskWorkspaceLinks';

interface TaskCardProps {
  task: PlannerTask & Partial<TaskPlanning>;
  onEdit: () => void;
  onDelete: () => void;
  onToggle: () => void;
  onTogglePin?: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  onCopy?: () => void;
  onAuxAction?: () => void;
  auxActionLabel?: string;
  bucketName?: string;
  dragLabel?: string;
  draggable?: boolean;
  isDragging?: boolean;
  isSelected?: boolean;
  isFreshHighlight?: boolean;
  isUploadedHighlight?: boolean;
  isDropSettled?: boolean;
  onSelectionChange?: (selected: boolean) => void;
  onCardDragOver?: (event: DragEvent<HTMLElement>) => void;
  onCardDrop?: (event: DragEvent<HTMLElement>) => void;
  onDragStart: (event: DragEvent<HTMLElement>) => void;
  onDragEnd: () => void;
}

export function TaskCard({ task, onEdit, onDelete, onToggle, onTogglePin, onMoveUp, onMoveDown,
  canMoveUp = false, canMoveDown = false, onCopy, onAuxAction, auxActionLabel, bucketName,
  dragLabel = '⠿', draggable = true, isDragging = false, isSelected = false, isFreshHighlight = false,
  isUploadedHighlight = false, isDropSettled = false, onSelectionChange, onCardDragOver, onCardDrop, onDragStart, onDragEnd,
}: TaskCardProps) {
  return <article
    className={`task-card${task.completed ? ' completed' : ''}${isDragging ? ' is-dragging' : ''}${isSelected ? ' is-selected' : ''}${isFreshHighlight ? ' fresh-task-highlight' : ''}${isUploadedHighlight ? ' uploaded-task-highlight' : ''}${isDropSettled ? ' drop-settled' : ''}`}
    onDragOver={onCardDragOver} onDrop={onCardDrop}>
    <div className="task-card-header">
      {onSelectionChange ? <TaskSelectionCheckbox taskTitle={task.title} selected={isSelected} onChange={onSelectionChange} /> : null}
      <label className="completion-control" title={task.completed ? 'Mark incomplete' : 'Mark complete'}>
        <input type="checkbox" checked={task.completed} onChange={onToggle} aria-label={`Mark "${task.title}" complete`} />
        <span aria-hidden="true" />
      </label>
      <button type="button" className="task-title" onClick={onEdit}>{task.title}</button>
    </div>
    {Boolean(task.priority || task.resourceTags?.length) && <div className="task-planning-tags task-meta">
      {task.priority ? <strong>{priorityNames[task.priority]} priority</strong> : null}
      {task.resourceTags?.map(tag => <span key={tag}>#{tag}</span>)}
    </div>}
    {task.description ? <p>{task.description}</p> : null}
    {bucketName ? <p className="task-meta">Bucket: {bucketName}</p> : null}
    <div className="task-card-actions">
      <div className="task-placement-actions" role="group" aria-label="Task position and pinning">
        <span className="drag-hint interaction-drag-handle drag-handle" title="Drag to move" aria-hidden="true"
          draggable={draggable} onDragStart={onDragStart} onDragEnd={onDragEnd}>{dragLabel}</span>
        {onMoveUp ? <button type="button" className="icon-button task-move-button" onClick={onMoveUp} disabled={!canMoveUp} title="Move task up" aria-label="Move task up">↑</button> : null}
        {onMoveDown ? <button type="button" className="icon-button task-move-button" onClick={onMoveDown} disabled={!canMoveDown} title="Move task down" aria-label="Move task down">↓</button> : null}
        {onTogglePin ? <button type="button" className={`text-button${task.pinned ? ' is-pinned' : ''}`} onClick={onTogglePin}>{task.pinned ? 'Unpin' : 'Pin'}</button> : null}
      </div>
      <div className="task-edit-actions" role="group" aria-label="Task editing">
        {onCopy ? <button type="button" className="text-button" onClick={onCopy}>Copy</button> : null}
        {onAuxAction && auxActionLabel ? <button type="button" className="text-button" onClick={onAuxAction}>{auxActionLabel}</button> : null}
        <button type="button" className="text-button" onClick={onEdit}>Edit</button>
        <button type="button" className="text-button danger" onClick={onDelete}>Delete</button>
      </div>
    </div>
    <TaskWorkspaceLinks taskId={task.id} />
  </article>;
}
