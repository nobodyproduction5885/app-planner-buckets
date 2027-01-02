import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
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
