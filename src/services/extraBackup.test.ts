// @vitest-environment node
import { expect, it, vi } from 'vitest';
import { ExtraBackup } from './extraBackup';
import { backupKey, openBackup, type Envelope } from './backupEncryption';

function fixture() {
  let settings: Record<string, unknown> | null = null;
  const writes: Record<string, unknown>[] = [];
  let fail = false;
  const run = vi.fn(async (name: string, args: Record<string, unknown>) => {
    if (name === 'backup_settings') return settings;
    if (name === 'backup_disable') { settings = null; return; }
    if (name === 'backup_choose') {
      settings = { id: args.id, oneDrive: args.oneDrive, proof: args.proof, last: null };
      return settings;
    }
    if (name === 'backup_write') {
      if (fail) throw new Error('sensitive failure detail');
      settings = { ...settings, last: args.day };
      writes.push(args);
      return settings;
    }
    throw new Error(name);
  });
  return { run, writes, nextDay() { settings = { ...settings, last: '2000-01-01' }; }, fail() { fail = true; } };
}

it('defaults to local, skips stale sessions and stops after disabling', async () => {
  const f = fixture();
  const service = new ExtraBackup(f.run);
  await service.start(4, 'original');
  service.saved(4, 'new');
  expect(f.writes).toHaveLength(0);
  await service.choose(false, null);
  expect(f.writes).toHaveLength(1);
  service.saved(4, 'next');
  expect(f.writes).toHaveLength(1);
  f.nextDay();
  const restarted = new ExtraBackup(f.run);
  await restarted.start(5, 'initial');
  restarted.saved(4, 'stale');
  expect(f.writes).toHaveLength(1);
  restarted.saved(5, 'today');
  await vi.waitFor(() => expect(restarted.snapshot().isBusy).toBe(false));
  expect(f.writes).toHaveLength(2);
  await restarted.disable();
  restarted.saved(5, 'later');
  expect(restarted.snapshot().config).toBeNull();
  expect(f.writes).toHaveLength(2);
});

it('pauses encrypted copies after restart and never sends the password or plain data', async () => {
  const f = fixture();
  const password = 'sample passphrase for tests';
  const service = new ExtraBackup(f.run);
  await service.start(1, 'synthetic data');
  await service.choose(true, password);
  expect(f.writes).toHaveLength(1);
  const restarted = new ExtraBackup(f.run);
  f.nextDay();
  await restarted.start(2, 'synthetic data');
  restarted.saved(2, 'latest local save');
  expect(restarted.snapshot().isLocked).toBe(true);
  await restarted.unlock('incorrect synthetic passphrase');
  expect(restarted.snapshot().isLocked).toBe(true);
  expect(f.writes).toHaveLength(1);
  await restarted.unlock(password);
  await vi.waitFor(() => expect(f.writes).toHaveLength(2));
  const encrypted = JSON.parse(String(f.writes[1].sealed)) as Envelope;
  expect(await openBackup(encrypted, await backupKey(password, encrypted.salt))).toBe('latest local save');
  for (const secret of [password, 'synthetic data', 'latest local save']) {
    expect(JSON.stringify(f.run.mock.calls)).not.toContain(secret);
  }
}, 30000);

it('reports a failed folder write separately and redacts private details', async () => {
  const f = fixture();
  const service = new ExtraBackup(f.run);
  await service.start(1, 'plan');
  f.fail();
  await service.choose(false, null);
  expect(service.snapshot().error).toContain('Extra copy unavailable');
  expect(service.snapshot().error).not.toContain('sensitive');
  expect(service.snapshot().config?.last).toBeNull();
  await service.disable();
  expect(service.snapshot().error).toBeNull();
});

it('cancelled native selection never writes', async () => {
  const invoke = vi.fn(async () => null);
  const service = new ExtraBackup(invoke);
  await service.start(1, 'plan');
  await service.choose(true, null);
  expect(invoke).toHaveBeenCalledTimes(2);
  expect(service.snapshot().config).toBeNull();
});
