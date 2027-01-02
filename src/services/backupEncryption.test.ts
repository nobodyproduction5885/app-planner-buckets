// @vitest-environment node
import { expect, it } from 'vitest';
import { backupKey, isEnvelope, openBackup, sealBackup } from './backupEncryption';
import { workspaceFixture } from '../test/workspaceFixture';

it('round trips a full workspace with independent IVs and a nonexportable key', async () => {
  const planner = workspaceFixture();
  planner.tasks[0].description = 'Fictional notes ' + String.fromCodePoint(0x1f33f);
  const serialized = JSON.stringify(planner);
  const password = 'fictional passphrase one';
  const key = await backupKey(password);
  expect(key.key.extractable).toBe(false);
  const first = await sealBackup(serialized, key);
  const second = await sealBackup(serialized, key);
  expect(first.iv).not.toBe(second.iv);
  expect(isEnvelope(first)).toBe(true);
  expect(JSON.stringify(first)).not.toContain('Fictional notes');
  expect(JSON.stringify(first)).not.toContain(password);
  const restored = await backupKey(password, first.salt);
  expect(JSON.parse(await openBackup(first, restored))).toEqual(planner);
}, 20000);

it('rejects a wrong passphrase, damaged backup and settings substituted for data', async () => {
  const key = await backupKey('synthetic test one');
  const value = await sealBackup('synthetic data', key);
  const wrong = await backupKey('synthetic test two', value.salt);
  await expect(openBackup(value, wrong)).rejects.toThrow();
  await expect(openBackup({ ...value, body: value.body.slice(4) }, key)).rejects.toThrow();
  await expect(openBackup(value, key, 'check')).rejects.toThrow();
  expect(isEnvelope({ ...value, version: 2 })).toBe(false);
  await expect(backupKey('short')).rejects.toThrow();
}, 20000);
