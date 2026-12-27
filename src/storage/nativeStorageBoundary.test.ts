import { describe, expect, it, vi } from 'vitest';
import { bootstrapDesktopPlannerStorage } from './plannerStorageRuntime';

describe('native storage input rejection', () => {
  it.each([
    'Native storage input exceeds its byte limit. Existing files were retained.',
    'Native backup inventory exceeds its file limit. No files were pruned.',
    'Native storage input must not be a reparse point.',
  ])('does not migrate or write after bootstrap rejects: %s', async (message) => {
    const invokeCommand = vi.fn(async (): Promise<never> => { throw new Error(message); });
    const loadLegacy = vi.fn(() => { throw new Error('Legacy migration must not run.'); });

    await expect(bootstrapDesktopPlannerStorage(invokeCommand, loadLegacy)).rejects.toThrow(message);

    expect(invokeCommand).toHaveBeenCalledTimes(1);
    expect(invokeCommand).toHaveBeenCalledWith('desktop_storage_bootstrap');
    expect(loadLegacy).not.toHaveBeenCalled();
  });
});
