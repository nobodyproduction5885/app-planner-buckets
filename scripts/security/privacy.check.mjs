import assert from 'node:assert/strict';
import test from 'node:test';
import { assertSecretFreeEnvironment, sensitiveFilename, scanText } from './privacy.mjs';

test('rejects build credentials without printing their value', () => {
  assert.doesNotThrow(() => assertSecretFreeEnvironment({ GH_TOKEN: '' }));
  for (const key of ['NPM_TOKEN', 'GH_TOKEN', 'GITHUB_TOKEN', 'TAURI_SIGNING_PRIVATE_KEY', 'TAURI_SIGNING_PRIVATE_KEY_PASSWORD']) {
    assert.throws(() => assertSecretFreeEnvironment({ [key]: 'fixture-only' }),
      error => error.message.includes(key) && !error.message.includes('fixture-only'));
  }
});

test('distinguishes examples from local state and backup paths', () => {
  for (const path of ['.env.example', 'nested/.env.template', 'src/main.tsx']) assert.equal(sensitiveFilename(path), false);
  for (const path of ['.env', 'nested/.env.local', 'restore-recovery.json', 'backup/operation-1.json',
    'planner-v2.json', 'sample.PFX', 'db.sqlite3', 'bundle.exe']) assert.equal(sensitiveFilename(path), true);
});

test('reports a credential location without leaking its contents', () => {
  const sample = ['https:', '//user', ':fixture', '@example.invalid'].join('');
  assert.deepEqual(scanText('ok\n' + sample), [{ rule: 'credentialed-url', line: 2 }]);
});
