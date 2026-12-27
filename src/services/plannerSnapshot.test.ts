import { describe, expect, it } from 'vitest';
import { captureValidatedJson } from './plannerSnapshot';
import { createInitialPlannerDataV2 } from '../types/v2';
import { isValidPlannerDataV2 } from '../types/validators';

const capture = (data: ReturnType<typeof createInitialPlannerDataV2>) =>
  captureValidatedJson(data, isValidPlannerDataV2);

describe('planner JSON persistence boundary', () => {
  it('captures independent data and exactly matching serialized bytes', () => {
    const data = createInitialPlannerDataV2();
    const snapshot = capture(data);
    data.projects[0].name = 'Changed later';
    expect(snapshot.value.projects[0].name).toBe('My Planner');
    expect(JSON.parse(snapshot.serialized)).toEqual(snapshot.value);
  });

  it('rejects a valid input whose JSON representation is invalid', () => {
    const data = Object.assign(createInitialPlannerDataV2(), { toJSON: () => ({ version: 2 }) });
    expect(isValidPlannerDataV2(data)).toBe(true);
    expect(() => capture(data)).toThrow('Nothing was written.');
  });

  it('rejects a sparse collection that JSON converts into invalid null records', () => {
    const data = createInitialPlannerDataV2();
    data.tasks = new Array(1);
    expect(() => capture(data)).toThrow('Nothing was written.');
  });

  it('does not return a snapshot for invalid data', () => {
    const data = createInitialPlannerDataV2();
    data.projects = [];
    expect(() => capture(data)).toThrow('Nothing was written.');
  });

  it('sanitizes cyclic data and exceptions from serialization hooks', () => {
    const cyclic = createInitialPlannerDataV2();
    Object.assign(cyclic, { self: cyclic });
    expect(() => capture(cyclic)).toThrow('Nothing was written.');
    const throwing = Object.assign(createInitialPlannerDataV2(), {
      toJSON: () => { throw new Error('synthetic-private-task-content'); },
    });
    expect(() => capture(throwing)).toThrow('Planner data could not be safely serialized. Nothing was written.');
    expect(() => capture(throwing)).not.toThrow('synthetic-private-task-content');
  });

  it('uses one serialization, not a separately generated write payload', () => {
    let calls = 0;
    const data = Object.assign(createInitialPlannerDataV2(), {
      toJSON: () => { calls += 1; return createInitialPlannerDataV2(); },
    });
    const snapshot = capture(data);
    expect(calls).toBe(1);
    expect(snapshot.serialized).toBe(JSON.stringify(snapshot.value));
  });

  it('preserves valid Unicode and JSON-compatible additional fields', () => {
    const data = Object.assign(createInitialPlannerDataV2(), { metadata: { note: 'Synthetic — α' } });
    expect(capture(data).value).toEqual(data);
  });
});
