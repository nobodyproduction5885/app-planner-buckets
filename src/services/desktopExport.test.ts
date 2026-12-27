import { describe, expect, it, vi } from 'vitest';
import { exportDesktopJson, validateDesktopExportReceipt } from './desktopExport';

const filename = 'bsp-planner-all-2026-11-10-120000.json';
const payload = {
  version: 2,
  projects: [], buckets: [], tasks: [], templates: [], templateDefinitions: [],
};

describe('desktop native Save As contract', () => {
  it('passes only bytes and a bounded filename to the native command', async () => {
    const serialized = JSON.stringify(payload, null, 2);
    const bytes = new TextEncoder().encode(serialized).length;
    const invoke = vi.fn(async () => JSON.stringify({ status: 'saved', bytes }));
    expect(await exportDesktopJson(payload, filename, invoke)).toEqual({ status: 'saved', bytes });
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith('desktop_export_json', {
      serialized, suggestedFilename: filename,
    });
    expect(JSON.stringify(invoke.mock.calls)).not.toContain('destination');
  });

  it('treats explicit cancellation as no saved file', async () => {
    const invoke = vi.fn(async () => '{"status":"cancelled"}');
    expect(await exportDesktopJson(payload, filename, invoke)).toEqual({ status: 'cancelled' });
  });

  it('refuses ambiguous and fabricated save confirmations', () => {
    for (const raw of [
      '', 'null', '{}', '{"status":"saved"}', '{"status":"saved","bytes":0}',
      '{"status":"saved","bytes":10,"path":"untrusted"}',
      '{"status":"cancelled","bytes":0}', '{"status":"unknown"}',
    ]) {
      expect(() => validateDesktopExportReceipt(raw, 10)).toThrow();
    }
    expect(validateDesktopExportReceipt('{"status":"saved","bytes":10}', 10)).toEqual({
      status: 'saved', bytes: 10,
    });
  });

  it('blocks invalid filenames before the native dialog is opened', async () => {
    const invoke = vi.fn(async () => '{"status":"cancelled"}');
    for (const name of ['../outside.json', 'bsp-planner-.json', 'bsp-planner-X.json', 'bsp-planner-test.txt']) {
      await expect(exportDesktopJson(payload, name, invoke)).rejects.toThrow();
    }
    expect(invoke).not.toHaveBeenCalled();
  });
});
