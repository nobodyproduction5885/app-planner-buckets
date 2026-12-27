import { invoke } from '@tauri-apps/api/core';

export type DesktopExportResult =
  | { status: 'saved'; bytes: number }
  | { status: 'cancelled' };

export type DesktopExportInvoke = (
  command: string,
  args: Record<string, unknown>,
) => Promise<string>;

export const validateDesktopExportReceipt = (
  response: string,
  expectedBytes: number,
): DesktopExportResult => {
  let value: unknown;
  try {
    value = JSON.parse(response);
  } catch {
    throw new Error('Native export receipt was invalid.');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Native export receipt was invalid.');
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  if (record.status === 'cancelled' && keys.length === 1 && keys[0] === 'status') {
    return { status: 'cancelled' };
  }
  if (
    record.status === 'saved'
    && keys.length === 2
    && keys[0] === 'bytes'
    && keys[1] === 'status'
    && Number.isSafeInteger(record.bytes)
    && record.bytes === expectedBytes
  ) {
    return { status: 'saved', bytes: expectedBytes };
  }
  throw new Error('Native export receipt did not confirm exact saved bytes.');
};

/** The OS file picker stays native; no destination path crosses into JavaScript. */
export async function exportDesktopJson(
  payload: unknown,
  suggestedFilename: string,
  invokeCommand: DesktopExportInvoke = (command, args) => invoke<string>(command, args),
): Promise<DesktopExportResult> {
  if (!/^bsp-planner-[a-z0-9-]+\.json$/.test(suggestedFilename)
    || suggestedFilename.length > 220) {
    throw new Error('Export filename is invalid.');
  }
  const serialized = JSON.stringify(payload, null, 2);
  if (typeof serialized !== 'string') {
    throw new Error('Export data is unavailable.');
  }
  const bytes = new TextEncoder().encode(serialized).length;
  if (bytes > 64 * 1024 * 1024) {
    throw new Error('Export exceeds the native file size limit.');
  }
  const receipt = await invokeCommand('desktop_export_json', {
    serialized,
    suggestedFilename,
  });
  return validateDesktopExportReceipt(receipt, bytes);
}
