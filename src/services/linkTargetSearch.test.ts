import { describe, expect, it } from 'vitest';
import { workspaceFixture } from '../test/workspaceFixture';
import { allLinkTargets, searchLinkTargets, targetKey, targetName, targetPlannerId } from './workspaceSelectors';

describe('shared reference picker', () => {
  it('matches the original labels, exclusions and order across kinds and queries', () => {
    const data = workspaceFixture();
    data.workspace!.repositoryLabels.push({ kind: 'planner', id: 'planner-alpha', label: 'synthetic/direct' });
    const source = 'task-alpha';
    const excluded = new Set(data.workspace!.taskLinks.filter(link => link.taskId === source).map(link => targetKey(link.target)));
    for (const kind of ['task', 'bucket', 'planner', 'project'] as const) {
      for (const query of ['', ' @BETA ', 'synthetic/direct', 'TASK-DONE', 'missing']) {
        const expected = allLinkTargets(data).filter(target => target.kind === kind
          && !(kind === 'task' && target.id === source) && !excluded.has(targetKey(target))
          && (targetName(data, target) + ' ' + target.id).toLowerCase().includes(query.trim().replace(/^@/, '').toLowerCase()));
        const result = searchLinkTargets(data, source, kind, query);
        expect(result.count).toBe(expected.length);
        expect(result.options).toEqual(expected.map(target => ({
          target, label: targetName(data, target),
          ownerName: kind === 'planner' ? undefined : data.projects.find(entry => entry.id === targetPlannerId(data, target))?.name,
        })));
      }
    }
  });

  it('counts the full result, caps the page and can find the last of 100,000 tasks', () => {
    const data = workspaceFixture();
    const base = data.tasks[1];
    data.tasks = [data.tasks[0], ...Array.from({ length: 99999 }, (_, i) => ({
      ...base, id: 'target-' + i, title: 'Task ' + i,
    }))];
    const page = searchLinkTargets(data, 'task-alpha', 'task', 'synthetic/beta');
    expect(page.count).toBe(99999);
    expect(page.options).toHaveLength(100);
    expect(page.options[99].target.id).toBe('target-99');
    const last = searchLinkTargets(data, 'task-alpha', 'task', 'target-99998');
    expect(last.count).toBe(1);
    expect(last.options[0].target).toEqual({ kind: 'task', id: 'target-99998' });
  });
});
