import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { inspectProductionAssets } from './production-assets.mjs';

function withSyntheticDist(testBody) {
  const owned = mkdtempSync(path.join(tmpdir(), 'nw-prod-asset-test-'));
  const dist = path.join(owned, 'dist');
  try {
    mkdirSync(path.join(dist, 'assets'), { recursive: true });
    writeFileSync(path.join(dist, 'index.html'), '<script type="module" src="/assets/app.js"></script>');
    writeFileSync(path.join(dist, 'assets', 'app.js'), 'document.title="Synthetic";');
    testBody(dist);
  } finally {
    rmSync(owned, { recursive: true, force: true });
  }
}

test('accepts synthetic production HTML and JS without the connector', () => {
  withSyntheticDist((dist) => assert.deepEqual(inspectProductionAssets(dist), { files: 2 }));
});

test('rejects connector markers in HTML, JavaScript, and CSS', () => {
  for (const [relative, content] of [
    ['index.html', '<script src="http://localhost:8097"></script>'],
    ['assets/app.js', 'const endpoint="ws://127.0.0.1:8097";'],
    ['assets/app.css', '/* planner-react-devtools-connector */'],
  ]) {
    withSyntheticDist((dist) => {
      writeFileSync(path.join(dist, relative), content);
      assert.throws(() => inspectProductionAssets(dist), /development-only connector/);
    });
  }
});

test('rejects missing production output or JavaScript bundle', () => {
  withSyntheticDist((dist) => {
    unlinkSync(path.join(dist, 'assets', 'app.js'));
    assert.throws(() => inspectProductionAssets(dist), /JavaScript bundle missing/);
    assert.throws(() => inspectProductionAssets(path.join(dist, 'missing')), /ENOENT/);
  });
});
