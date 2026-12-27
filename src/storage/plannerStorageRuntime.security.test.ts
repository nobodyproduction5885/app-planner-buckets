import { afterEach, describe, expect, it, vi } from 'vitest';
import * as persistence from '../services/plannerPersistence';
import { createInitialPlannerDataV2 } from '../types/v2';
import { BrowserPlannerStorageAdapter, DesktopPlannerStorageAdapter, type TauriInvoke } from './plannerStorageRuntime';

const storage = () => ({ getItem: () => null, setItem: () => {}, removeItem: () => {} });
function deferred() {
  let resolve!: () => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function desktop() {
  const calls: { command: string; args: Record<string, unknown> }[] = [];
  const invoke: TauriInvoke = async <T,>(command: string, args: Record<string, unknown> = {}): Promise<T> => {
    calls.push({ command, args });
    return JSON.stringify({ saved: true, stale: false, noOp: true, sequence: args.sequence, savedAt: args.savedAt }) as T;
  };
  const adapter = new DesktopPlannerStorageAdapter(invoke, { writable: true, session: 1, dataPath: 'synthetic/data', backupPath: 'synthetic/backups', warning: null });
  return { calls, adapter };
}

afterEach(() => vi.restoreAllMocks());

describe('serialized planner mutations', () => {
  it('rejects invalid serialized saves without invoking native storage', async () => {
    const { calls, adapter } = desktop();
    const data = Object.assign(createInitialPlannerDataV2(), { toJSON: () => ({ version: 2 }) });
    await expect(adapter.save(data)).rejects.toThrow('Nothing was written.');
    expect(calls).toHaveLength(0);
    await expect(adapter.flush()).resolves.toBeUndefined();
  });

  it('rejects invalid Restore bytes before any operation snapshot', async () => {
    const { calls, adapter } = desktop();
    const replacement = Object.assign(createInitialPlannerDataV2(), { toJSON: () => ({ version: 2 }) });
    await expect(adapter.replacePlanner(createInitialPlannerDataV2(), replacement, true, new AbortController().signal, () => {})).rejects.toThrow('Nothing was written.');
    expect(calls).toHaveLength(0);
  });

  it('sends the captured snapshot despite later caller mutation', async () => {
    const { calls, adapter } = desktop();
    const data = createInitialPlannerDataV2();
    const saved = adapter.save(data);
    data.projects[0].name = 'Changed later';
    await saved;
    expect(JSON.parse(calls[0].args.serialized as string).projects[0].name).toBe('My Planner');
  });
});

describe('browser save acknowledgments', () => {
  it('waits for acknowledgment instead of reporting Saved early', async () => {
    const pending = deferred();
    vi.spyOn(persistence, 'savePlannerDataV2ToLocalStorage').mockReturnValue(pending.promise);
    const adapter = new BrowserPlannerStorageAdapter(storage());
    const save = adapter.save(createInitialPlannerDataV2());
    expect(adapter.getStatus().phase).toBe('saving');
    pending.reject(new Error('Synthetic save failure'));
    await expect(save).rejects.toThrow('Synthetic save failure');
    expect(adapter.getStatus().phase).toBe('error');
  });

  it('does not let an older completion clear a newer pending save', async () => {
    const first = deferred(); const second = deferred();
    vi.spyOn(persistence, 'savePlannerDataV2ToLocalStorage').mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const adapter = new BrowserPlannerStorageAdapter(storage());
    const savedFirst = adapter.save(createInitialPlannerDataV2());
    const savedSecond = adapter.save(createInitialPlannerDataV2());
    first.resolve(); await savedFirst;
    expect(adapter.getStatus().phase).toBe('saving');
    await expect(adapter.flush()).rejects.toThrow();
    second.reject(new Error('Newer save failed'));
    await expect(savedSecond).rejects.toThrow('Newer save failed');
    expect(adapter.getStatus().phase).toBe('error');
  });

  it('does not let an older failure override a newer successful save', async () => {
    const first = deferred();
    vi.spyOn(persistence, 'savePlannerDataV2ToLocalStorage').mockReturnValueOnce(first.promise).mockReturnValueOnce(Promise.resolve());
    const adapter = new BrowserPlannerStorageAdapter(storage());
    const savedFirst = adapter.save(createInitialPlannerDataV2());
    await adapter.save(createInitialPlannerDataV2());
    first.reject(new Error('Older save failed'));
    await expect(savedFirst).rejects.toThrow('Older save failed');
    expect(adapter.getStatus().phase).toBe('saved');
    await expect(adapter.flush()).resolves.toBeUndefined();
  });
});
