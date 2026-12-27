import { describe, expect, it } from 'vitest';
import { isValidPlannerDataV2 } from './validators';
import type { PlannerDataV2 } from './v2';

const timestamp = '2026-01-01T00:00:00.000Z';
const fixture = (): PlannerDataV2 => ({
  version: 2,
  projects: [{ id: 'p', name: 'Synthetic project', description: '', priority: 0, pinned: false, createdAt: timestamp, updatedAt: timestamp }],
  templates: [{ id: 't', name: 'Synthetic template', description: '', active: true, createdAt: timestamp, updatedAt: timestamp }],
  templateDefinitions: [{ id: 'd', templateId: 't', name: 'Synthetic definition', description: '', priority: 0, defaultActive: true, position: 0, createdAt: timestamp, updatedAt: timestamp }],
  buckets: [], tasks: [],
});

const delimiterFixture = (): PlannerDataV2 => {
  const data = fixture();
  data.projects = ['a::b', 'a'].map((id) => ({ ...data.projects[0], id }));
  data.templateDefinitions = ['c', 'b::c'].map((id) => ({ ...data.templateDefinitions[0], id }));
  data.buckets = data.projects.map((project, index) => ({
    id: `bucket-${index}`, projectId: project.id, name: 'Synthetic bucket', description: '',
    templateDefinitionId: data.templateDefinitions[index].id, priority: 0, pinned: false,
    createdAt: timestamp, updatedAt: timestamp,
  }));
  return data;
};

describe('security and persistence validation boundaries', () => {
  it('rejects an overflowing JSON number before it can serialize to null', () => {
    const text = JSON.stringify(fixture()).replace('"position":0', '"position":1e309');
    const parsed = JSON.parse(text) as PlannerDataV2;
    expect(parsed.templateDefinitions[0].position).toBe(Infinity);
    expect(isValidPlannerDataV2(parsed)).toBe(false);
  });

  it('rejects every nonfinite position', () => {
    for (const position of [Infinity, -Infinity, NaN]) {
      const data = fixture(); data.templateDefinitions[0].position = position;
      expect(isValidPlannerDataV2(data)).toBe(false);
    }
  });

  it('preserves existing finite position semantics and JSON round-trip validity', () => {
    for (const position of [0, 0.5, 1, Number.MAX_SAFE_INTEGER, Number.MAX_VALUE]) {
      const data = fixture(); data.templateDefinitions[0].position = position;
      expect(isValidPlannerDataV2(data)).toBe(true);
      expect(isValidPlannerDataV2(JSON.parse(JSON.stringify(data)))).toBe(true);
    }
  });

  it('still rejects malformed and negative positions', () => {
    for (const position of [null, '1', -1]) {
      const data = fixture();
      const parsed = JSON.parse(JSON.stringify(data)) as { templateDefinitions: { position: unknown }[] };
      parsed.templateDefinitions[0].position = position;
      expect(isValidPlannerDataV2(parsed)).toBe(false);
    }
  });

  it('keeps distinct project-definition pairs distinct when IDs contain separators', () => {
    expect(isValidPlannerDataV2(delimiterFixture())).toBe(true);
  });

  it('still rejects an actual duplicate linked bucket within one project', () => {
    const data = delimiterFixture();
    data.buckets.push({ ...data.buckets[0], id: 'duplicate-link' });
    expect(isValidPlannerDataV2(data)).toBe(false);
  });
});
