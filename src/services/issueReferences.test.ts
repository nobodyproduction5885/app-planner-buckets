import { describe, expect, it } from 'vitest';
import { issueReferencesFromDescription } from './issueReferences';

describe('read-only canonical GitHub issue references', () => {
  it('derives bounded deduplicated HTTPS issue links from plain task descriptions', () => {
    const description = [
      'Next: https://github.com/example-org/sample-board/issues/111.',
      'Parent: (https://github.com/example-org/sample-docs/issues/15)',
      'Repeated: https://github.com/example-org/sample-board/issues/111',
    ].join('\n');
    expect(issueReferencesFromDescription(description)).toEqual([
      { owner: 'example-org', repository: 'sample-board', issue: 111,
        url: 'https://github.com/example-org/sample-board/issues/111' },
      { owner: 'example-org', repository: 'sample-docs', issue: 15,
        url: 'https://github.com/example-org/sample-docs/issues/15' },
    ]);
  });

  it('retains the exact explicitly saved canonical URL rather than synthesizing another endpoint', () => {
    const original = 'https://github.com/example-org/Planner.Repo/issues/143';
    expect(issueReferencesFromDescription('Owner link: ' + original)).toEqual([
      { owner: 'example-org', repository: 'Planner.Repo', issue: 143, url: original },
    ]);
  });

  it('never turns insecure, foreign-host, pull-request or action paths into issue links', () => {
    const text = [
      'http://github.com/example-org/repo/issues/12',
      'https://github.com.evil.invalid/example-org/repo/issues/12',
      'javascript:alert(1)',
      'https://github.com/example-org/repo/pull/12',
      'https://github.com/example-org/repo/issues/12/delete',
      'https://github.com/example-org/repo/issues/12?view=details',
      'https://github.com/example-org/repo/issues/0',
      'https://github.com/example-org/repo/issues/1',
    ].join(' ');
    expect(issueReferencesFromDescription(text).map((ref) => ref.issue)).toEqual([1]);
  });

  it('caps large descriptions to five source links without requesting issue state', () => {
    const text = Array.from({ length: 12 }, (_, n) =>
      `https://github.com/example-org/repo/issues/${n + 1}`).join(' ');
    expect(issueReferencesFromDescription(text)).toHaveLength(5);
    expect(issueReferencesFromDescription(text)[4].issue).toBe(5);
  });
});
