import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { validatePrivateBuild } from '../release/check-release-config.mjs';

const fixture = () => ({
  pkg: { name: 'planner-buckets', private: true, version: '1.2.0', scripts: {
    'desktop:build': 'npm run security:environment && npm run release:check && node scripts/release/build-private-desktop.mjs',
    'package:privacy': 'node scripts/security/package-privacy.mjs',
    build: 'npm run security:environment && tsc -b && vite build && npm run verify:production-assets',
    'verify:production-assets': 'node scripts/security/production-assets.mjs',
  } },
  tauri: { version: '1.2.0', identifier: 'com.nobodyworld.plannerbuckets', app: { withGlobalTauri: false, security: {
    csp: "default-src 'self'; object-src 'none'; script-src 'self'; connect-src 'self' ipc: http://ipc.localhost",
    devCsp: "script-src 'self' http://localhost:8097; connect-src 'self' ipc: http://ipc.localhost http://localhost:5173 ws://localhost:5173 http://localhost:8097 ws://localhost:8097",
  } } },
  releaseTauri: { bundle: { createUpdaterArtifacts: false } },
  npmLock: { name: 'planner-buckets', version: '1.2.0', packages: { '': { name: 'planner-buckets', version: '1.2.0' } } },
  cargo: '[package]\nname = "planner-buckets"\nversion = "1.2.0"\n',
  cargoLock: '[[package]]\nname = "planner-buckets"\nversion = "1.2.0"\n\n[[package]]\nname = "fixture-dependency"\nversion = "1.2.0"\n',
  capability: { windows: ['main'], permissions: ['clipboard-manager:allow-write-text', 'core:event:allow-listen', 'core:event:allow-unlisten'] },
  nativeEntry: 'fn run() {}', updater: 'reject_private_update(); "configured": false; "available": false;', automation: [],
});
test('accepts the private no-network build contract', () => assert.equal(validatePrivateBuild(fixture()), '1.2.0'));
test('accepts a consistently versioned 1.3.0 candidate without changing dependency identity', () => {
  const value = fixture();
  value.pkg.version = value.tauri.version = value.npmLock.version = value.npmLock.packages[''].version = '1.3.0';
  value.cargo = value.cargo.replace('1.2.0', '1.3.0');
  value.cargoLock = value.cargoLock.replace('version = "1.2.0"', 'version = "1.3.0"');
  assert.equal(validatePrivateBuild(value), '1.3.0');
  assert.match(value.cargoLock, /name = "fixture-dependency"\nversion = "1.2.0"/);
});
test('only the Cargo package table identifies the application', () => {
  const value = fixture();
  const dependency = '[dependencies.example]\r\nversion = "9.0.0"\r\n';
  value.cargo = dependency + value.cargo.replaceAll('\n', '\r\n');
  assert.equal(validatePrivateBuild(value), '1.2.0');
  value.cargo = dependency.replace('9.0.0', '1.2.0') + fixture().cargo.replace('1.2.0', '9.0.0');
  assert.throws(() => validatePrivateBuild(value), /version identity mismatch/);
  value.cargo = fixture().cargo.replace('planner-buckets', 'different-app');
  assert.throws(() => validatePrivateBuild(value), /version identity mismatch/);
});
test('rejects stale, missing or ambiguous application lock identity and release overrides', () => {
  for (const change of [
    (value) => { value.npmLock.version = '1.3.0'; },
    (value) => { value.npmLock.packages[''].version = '1.3.0'; },
    (value) => { delete value.npmLock.packages['']; },
    (value) => { value.npmLock.packages[''].name = 'other'; },
    (value) => { value.cargoLock = value.cargoLock.replace('version = "1.2.0"', 'version = "1.3.0"'); },
    (value) => { value.cargoLock = value.cargoLock.replace('name = "planner-buckets"', 'name = "other"'); },
    (value) => { value.cargoLock += '\n[[package]]\nname = "planner-buckets"\nversion = "1.2.0"\n'; },
    (value) => { value.releaseTauri.version = '1.3.0'; },
  ]) { const value = fixture(); change(value); assert.throws(() => validatePrivateBuild(value), /identity mismatch/); }
});
test('rejects publishing, mismatched identity, and activated workflows', () => {
  for (const change of [
    (value) => { value.pkg.private = false; },
    (value) => { value.pkg.version = '2.0.0'; },
    (value) => { value.tauri.identifier = 'other'; },
    (value) => { value.automation.push('release.yml'); },
    (value) => { value.releaseTauri.bundle.createUpdaterArtifacts = true; },
    (value) => { value.pkg.scripts['desktop:build'] = 'tauri build'; },
    (value) => { value.pkg.scripts.build = 'vite build'; },
    (value) => { delete value.pkg.scripts['verify:production-assets']; },
  ]) { const value = fixture(); change(value); assert.throws(() => validatePrivateBuild(value)); }
});
test('rejects remote network access and broader native authority', () => {
  for (const change of [
    (value) => { value.tauri.app.security.csp += ' https://example.invalid'; },
    (value) => { value.tauri.app.security.devCsp = value.tauri.app.security.devCsp.replace('ws://localhost:8097', 'wss://example.invalid'); },
    (value) => { value.tauri.app.security.devCsp = value.tauri.app.security.devCsp.replace("script-src 'self' http://localhost:8097", "script-src 'self' https://example.invalid"); },
    (value) => { value.capability.permissions.push('core:default'); },
    (value) => { value.capability.windows = ['*']; },
    (value) => { value.tauri.app.withGlobalTauri = true; },
    (value) => { value.nativeEntry = 'tauri_plugin_updater::Builder::new()'; },
    (value) => { value.updater += 'download_and_install'; },
    (value) => { value.updater = 'Ok(())'; },
  ]) { const value = fixture(); change(value); assert.throws(() => validatePrivateBuild(value)); }
});

test('keeps React DevTools an explicit dev-server-only opt-in', () => {
  const vite = fs.readFileSync(new URL('../../vite.config.ts', import.meta.url), 'utf8');
  const html = fs.readFileSync(new URL('../../index.html', import.meta.url), 'utf8');

  const pkg = JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.equal(
    pkg.scripts?.['devtools:react'],
    'npm run security:environment && npx --yes react-devtools@8.0.0',
  );
  assert.ok(vite.includes("loadEnv(mode, '.', 'NW_')"));
  assert.match(vite, /NW_REACT_DEVTOOLS/);
  assert.match(vite, /command === 'serve'/);
  assert.match(vite, /http:\/\/localhost:8097/);
  assert.match(vite, /injectTo:\s*'head-prepend'/);
  assert.doesNotMatch(html, /localhost:8097/);
});

test('excludes generated Cargo output from Vite file watching without silencing Rust sources', () => {
  const vite = fs.readFileSync(new URL('../../vite.config.ts', import.meta.url), 'utf8');
  const watch = vite.split('watch: {')[1]?.split('\n      },')[0];
  assert.ok(watch, 'Vite server.watch configuration must be present.');
  const match = watch.match(/ignored:\s*\[([^\]]*)\]/);
  assert.ok(match, 'Vite watcher must explicitly ignore generated Cargo output.');
  const patterns = [...match[1].matchAll(/'([^']+)'/g)].map(([, pattern]) => pattern);
  assert.deepEqual(patterns, ['**/src-tauri/target/**']);
});

test('installed lifecycle requires explicit disposable admission and verified artifact identity before mutation', () => {
  const source = fs.readFileSync(new URL('../acceptance/installed-lifecycle.ps1', import.meta.url), 'utf8');
  const firstMutation = source.indexOf('New-Item -ItemType Directory -Path $evidenceRoot');
  assert.ok(firstMutation > 0);
  for (const guard of [
    'DISPOSABLE_OWNER_ADMISSION_REQUIRED', 'INSTALLER_HASH_MISMATCH',
    'FRESH_EXTERNAL_EVIDENCE_DIRECTORY_REQUIRED',
    'Expected a fresh ephemeral Windows profile',
    'Planner Buckets was already registered before lifecycle testing',
    'PREEXISTING_PLANNER_PROCESS',
  ]) {
    const index = source.indexOf(guard);
    assert.ok(index > 0 && index < firstMutation, guard);
  }
  assert.ok(source.indexOf('Invoke-NsisSilent -Executable $installer') > firstMutation);
  assert.match(source, /\$ExpectedInstallerSha256/);
  assert.match(source, /\$ExpectedExecutableSha256/);
  assert.equal((source.match(/Assert-InstalledExecutable -Path \$/g) ?? []).length, 3);
  assert.doesNotMatch(source, /\$(?:env:)(?:RUNNER_TEMP|GITHUB_STEP_SUMMARY|GITHUB_RUN_ID|GITHUB_RUN_ATTEMPT)/i);
});

test('installed UI qualification precedes separately selected destructive lifecycle', () => {
  const script = fs.readFileSync(new URL('../acceptance/installed-lifecycle.ps1', import.meta.url), 'utf8');
  const journey = fs.readFileSync(new URL('../acceptance/InstalledPlanner.Journey.ps1', import.meta.url), 'utf8');
  const launch = script.indexOf('$app = Start-InstalledShortcut');
  const restart = script.indexOf('Confirm-InstalledPlannerRestart $app');
  const hold = script.indexOf('if (-not $IncludeDestructiveLifecycle)');
  assert.ok(launch > script.indexOf('Invoke-NsisSilent -Executable $installer') && restart > launch);
  assert.ok(hold > restart && hold < script.indexOf('Write-Utf8Json -Value $firstPlanner'));
  assert.match(journey, /Start-Process -FilePath \$links\[0\]\.FullName -PassThru/);
  assert.match(journey, /Confirm-NativeProcessWindow/);
  assert.doesNotMatch(journey, /Write-Utf8Json|Stop-Process|\.Kill\s*\(/);
});
test('installed lifecycle refuses uncertain or failed normal close without forced termination', () => {
  const source = fs.readFileSync(new URL('../acceptance/installed-lifecycle.ps1', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /\bStop-Process\b|\.Kill\s*\(|\btaskkill(?:\.exe)?\b/i);
  assert.match(source, /\$Process\.CloseMainWindow\(\)/);
  assert.match(source, /\$Process\.WaitForExit\(15000\)/);
  assert.match(source, /INSTALLED_NORMAL_CLOSE_TIMEOUT/);
  assert.match(source, /INSTALLED_NORMAL_CLOSE_NONZERO/);
  assert.match(source, /interactiveDeleteAppDataOption = 'NOT_RUN'/);
});
