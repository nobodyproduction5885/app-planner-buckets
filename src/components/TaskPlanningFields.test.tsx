import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { workspaceFixture } from '../test/workspaceFixture';
import { normalizeResourceTags } from '../types/migration';
import { TaskEditor } from './TaskEditor';

it('adds individual tags, normalizes duplicates and commits a pending tag on create', () => {
  const onSave = vi.fn();
  render(<TaskEditor task={null} defaultBucketId={null} buckets={[]} onSave={onSave} onClose={vi.fn()} />);
  fireEvent.change(screen.getByLabelText('Task name'), { target: { value: 'Prepare notes' } });
  const tag = screen.getByLabelText('Resource tag');
  fireEvent.change(tag, { target: { value: ' Alpha ' } });
  fireEvent.keyDown(tag, { key: 'Enter' });
  expect(onSave).not.toHaveBeenCalled();
  fireEvent.change(tag, { target: { value: 'alpha' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add tag' }));
  expect(screen.getAllByRole('button', { name: 'Remove tag alpha' })).toHaveLength(1);
  fireEvent.change(tag, { target: { value: 'A, B' } });
  fireEvent.change(screen.getByLabelText('Priority'), { target: { value: '2' } });
  fireEvent.click(screen.getByRole('button', { name: 'Create task' }));
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ priority: 2, resourceTags: ['a, b', 'alpha'] }));
});

it('removes just the selected tag, clears priority and keeps existing punctuation', () => {
  const onSave = vi.fn();
  const task = workspaceFixture().tasks[0];
  task.priority = 3;
  task.resourceTags = normalizeResourceTags(['A, B', 'other']);
  render(<TaskEditor task={task} defaultBucketId={null} buckets={[]} onSave={onSave} onClose={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Remove tag other' }));
  fireEvent.change(screen.getByLabelText('Priority'), { target: { value: '0' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ priority: 0, resourceTags: ['a, b'] }));
});
