import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FORBIDDEN = ['localhost:8097', '127.0.0.1:8097', 'planner-react-devtools-connector'];
const TEXT_ASSET = /\.(?:html|js|css|map|json|svg|txt)$/i;
const MAX_BYTES = 128 * 1024 * 1024;
const MAX_ENTRIES = 4096;

// This explicitly targets the standalone connector; React's generic
// __REACT_DEVTOOLS_GLOBAL_HOOK__ is not evidence of its inclusion.
export function inspectProductionAssets(distRoot) {
  const root = path.resolve(distRoot);
  const info = fs.lstatSync(root);
  if (!info.isDirectory() || info.isSymbolicLink()) {
    throw new Error('Production output is not a regular directory.');
  }
  let entries = 0;
  let bytes = 0;
  let files = 0;
  let jsCount = 0;
  let indexSeen = false;
  const pending = [root];
  while (pending.length) {
    const current = pending.pop();
    for (const item of fs.readdirSync(current, { withFileTypes: true })) {
      if (++entries > MAX_ENTRIES) throw new Error('Production inventory exceeds limit.');
      if (item.isSymbolicLink()) throw new Error('Production output contains a linked artifact.');
      const name = path.join(current, item.name);
      if (item.isDirectory()) {
        pending.push(name);
        continue;
      }
      if (!item.isFile()) throw new Error('Unexpected production filesystem object.');
      if (!TEXT_ASSET.test(item.name)) continue;
      const stat = fs.lstatSync(name);
      if (!stat.isFile() || stat.isSymbolicLink()) {
        throw new Error('Production artifact changed during inspection.');
      }
      bytes += stat.size;
      if (bytes > MAX_BYTES) throw new Error('Production text inspection exceeds budget.');
      const contents = fs.readFileSync(name, 'utf8');
      if (FORBIDDEN.some((token) => contents.includes(token))) {
        throw new Error('Production frontend contains a development-only connector marker.');
      }
      files += 1;
      if (/\.js$/i.test(item.name)) jsCount += 1;
      if (name === path.join(root, 'index.html')) indexSeen = true;
    }
  }
  if (!indexSeen || jsCount === 0) throw new Error('Production frontend index or JavaScript bundle missing.');
  return { files };
}

function main() {
  const root = fileURLToPath(new URL('../../dist/', import.meta.url));
  const result = inspectProductionAssets(root);
  console.log('Production frontend DevTools exclusion: PASS (' + result.files + ' text assets inspected).');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); }
  catch {
    console.error('Production frontend DevTools exclusion: FAIL/BLOCKED (no raw asset content disclosed).');
    process.exitCode = 1;
  }
}
