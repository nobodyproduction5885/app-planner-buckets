import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { approvedCi } from '../release/check-release-config.mjs';

test('only the reviewed read-only CI definition is approved', () => {
  const source = fs.readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');
  assert.equal(approvedCi('ci.yml', source), true);
  assert.equal(approvedCi('release.yml', source), false);
  assert.equal(approvedCi('ci.yml', source.replace('contents: read', 'contents: write')), false);
  assert.equal(approvedCi('ci.yml', source + '      - run: npm publish\n'), false);
});
