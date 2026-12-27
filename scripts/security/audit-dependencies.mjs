import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertSecretFreeEnvironment } from './privacy.mjs';

export function npmAuditPass(report, exitCode) {
  const counts = report?.metadata?.vulnerabilities;
  if (report?.error || !counts || exitCode !== 0) return false;
  return ['info', 'low', 'moderate', 'high', 'critical', 'total'].every((key) => counts[key] === 0);
}
export function cargoAuditPass(report, exitCode) {
  if (report?.error || exitCode !== 0 || report?.vulnerabilities?.count !== 0 || report.vulnerabilities.found !== false) return false;
  if (!report.warnings || typeof report.warnings !== 'object' || Array.isArray(report.warnings)) return false;
  return Object.values(report.warnings).every((warnings) => Array.isArray(warnings) && warnings.length === 0);
}
function main() {
  assertSecretFreeEnvironment(process.env);
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const execute = (command, args) => spawnSync(command, args, {
    cwd: root, encoding: 'utf8', timeout: 120_000, maxBuffer: 16 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'], shell: false,
  });
  const results = [];
  const jsonAudit = (label, command, args, accept) => {
    const result = execute(command, args);
    let passed = false;
    try { passed = !result.error && accept(JSON.parse(result.stdout), result.status); } catch { /* Malformed/unavailable evidence fails closed. */ }
    results.push({ label, passed });
  };
  if (process.env.npm_execpath) {
    jsonAudit('npm advisories, all severities', process.execPath, [process.env.npm_execpath, 'audit', '--json', '--audit-level=low'], npmAuditPass);
  } else results.push({ label: 'npm audit (run through npm run verify:security)', passed: false });
  jsonAudit('Rust advisories and maintenance warnings', 'cargo', ['audit', '--json', '--file', 'src-tauri/Cargo.lock'], cargoAuditPass);
  const shallow = execute('git', ['rev-parse', '--is-shallow-repository']);
  const fullHistory = !shallow.error && shallow.status === 0 && shallow.stdout.trim() === 'false';
  results.push({ label: 'Non-shallow local history', passed: fullHistory });
  const integrity = execute('git', ['fsck', '--full', '--no-dangling']);
  results.push({ label: 'Git object integrity', passed: !integrity.error && integrity.status === 0 });
  if (fullHistory) {
    const secrets = execute('gitleaks', ['git', '--redact', '--no-banner', '--log-opts=--all']);
    results.push({ label: 'Secret scan of locally available refs', passed: !secrets.error && secrets.status === 0 });
  } else results.push({ label: 'Secret history scan (incomplete history)', passed: false });
  for (const result of results) console.log(`${result.passed ? 'PASS' : 'FAIL/BLOCKED'}: ${result.label}`);
  console.log('No raw scanner output was published. Missing tools, network failures, unexpected reports, warnings, and nonzero exits do not count as a clean audit.');
  if (results.some((result) => !result.passed)) process.exitCode = 1;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); } catch { console.error('Security audit could not complete; no clean result is recorded.'); process.exitCode = 1; }
}
