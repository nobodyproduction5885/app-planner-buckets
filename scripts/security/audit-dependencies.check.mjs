import { test } from 'node:test';
import assert from 'node:assert/strict';
import { npmAuditPass, cargoAuditPass } from './audit-dependencies.mjs';
const npmClean = () => ({ metadata: { vulnerabilities: { info: 0, low: 0, moderate: 0, high: 0, critical: 0, total: 0 } } });
const cargoClean = () => ({ vulnerabilities: { found: false, count: 0 }, warnings: {} });
test('accepts only complete clean npm evidence and a successful exit', () => {
  assert.equal(npmAuditPass(npmClean(), 0), true);
  for (const status of [1, null]) assert.equal(npmAuditPass(npmClean(), status), false);
  assert.equal(npmAuditPass({}, 0), false);
  assert.equal(npmAuditPass({ error: {} }, 0), false);
  const report = npmClean(); report.metadata.vulnerabilities.low = 1;
  assert.equal(npmAuditPass(report, 0), false);
});
test('fails closed for Rust warnings, findings, missing data, and tool failures', () => {
  assert.equal(cargoAuditPass(cargoClean(), 0), true);
  assert.equal(cargoAuditPass(cargoClean(), null), false);
  assert.equal(cargoAuditPass({}, 0), false);
  assert.equal(cargoAuditPass({ vulnerabilities: { found: false, count: 0 } }, 0), false);
  const report = cargoClean(); report.warnings.unmaintained = [{ id: 'synthetic' }];
  assert.equal(cargoAuditPass(report, 0), false);
  assert.equal(cargoAuditPass({ vulnerabilities: { found: true, count: 1 }, warnings: {} }, 0), false);
});
