import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanBytes, scanRepository, scanText } from './privacy.mjs';

const script = fileURLToPath(new URL('./privacy.mjs', import.meta.url));
const syntheticPath = ['C:', 'Users', 'synthetic-person', 'Documents', 'item.json'].join(String.fromCharCode(92));
const syntheticToken = 'ghp_' + 'a'.repeat(36);
function fixture(t) {
  const parent = mkdtempSync(path.join(tmpdir(), 'planner-privacy-unit-'));
  const root = path.join(parent, 'repo'); mkdirSync(root);
  // Disposable synthetic test fixtures only; no existing checkout or user data.
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', ['-C', root, ...args], { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' });
  git('init', '--quiet');
  const write = (name, value) => writeFileSync(path.join(root, name), value);
  return { parent, root, git, write };
}

function utf16be(text) {
  return Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(text, 'utf16le').swap16()]);
}

test('reports all affected original lines without copying values', () => {
  const results = scanText(`${syntheticPath}\nclean\n${syntheticPath}`);
  assert.deepEqual(results.filter((item) => item.rule === 'personal-windows-path').map((item) => item.line), [1, 3]);
  assert.equal(JSON.stringify(results).includes('synthetic-person'), false);
});
test('decodes percent escapes even beside an unrelated malformed percent sign', () => {
  assert.ok(scanText('progress 50% ' + encodeURIComponent(syntheticPath)).length);
});
test('detects Unicode and numeric HTML escapes on their original line', () => {
  const escaped = syntheticPath.replaceAll(String.fromCharCode(92), String.raw`\u005c`);
  const html = syntheticPath.replaceAll(String.fromCharCode(92), '&#92;');
  assert.ok(scanText(escaped).length);
  assert.equal(scanText(`clean\n${html}`)[0].line, 2);
});
test('detects UTF-8, UTF-16LE and UTF-16BE text evidence', () => {
  for (const bytes of [Buffer.from(syntheticPath), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(syntheticPath, 'utf16le')]), utf16be(syntheticPath)]) {
    assert.ok(scanBytes(bytes).findings.some((item) => item.rule === 'personal-windows-path'));
  }
});
test('detects BOM-less UTF-16 strings and rejects malformed BOM-tagged input', () => {
  assert.ok(scanBytes(Buffer.from(syntheticPath, 'utf16le')).findings.length);
  assert.ok(scanBytes(Buffer.from(syntheticPath, 'utf16le').swap16()).findings.length);
  assert.throws(() => scanBytes(Buffer.from([0xff, 0xfe, 0x41])));
});
test('stdin cannot bypass the scanner through UTF-16 encoding', () => {
  const result = spawnSync(process.execPath, [script, '--stdin'], { input: utf16be(syntheticToken), encoding: 'utf8', env: { ...process.env, GH_TOKEN: '', GITHUB_TOKEN: '', NPM_TOKEN: '', TAURI_SIGNING_PRIVATE_KEY: '', TAURI_SIGNING_PRIVATE_KEY_PASSWORD: '' } });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /github-token/);
  assert.equal((result.stdout + result.stderr).includes(syntheticToken), false);
});
test('clean tracked and untracked source passes', (t) => {
  const f = fixture(t); f.write('tracked.txt', 'safe\n'); f.git('add', 'tracked.txt'); f.write('new.txt', 'safe new\n');
  const result = scanRepository(f.root);
  assert.deepEqual(result.failures, []); assert.equal(result.indexFiles, 1);
});
test('staged secret is detected even after the worktree was cleaned', (t) => {
  const f = fixture(t); f.write('note.txt', syntheticToken); f.git('add', 'note.txt'); f.write('note.txt', 'safe');
  const result = scanRepository(f.root);
  assert.ok(result.failures.some((item) => item.startsWith('index/note.txt') && item.includes('github-token')));
  assert.equal(JSON.stringify(result).includes(syntheticToken), false);
});
test('unstaged secret is detected when the index is clean', (t) => {
  const f = fixture(t); f.write('note.txt', 'safe'); f.git('add', 'note.txt'); f.write('note.txt', syntheticToken);
  assert.ok(scanRepository(f.root).failures.some((item) => item.startsWith('worktree/note.txt') && item.includes('github-token')));
});
test('a missing working file does not hide a still-staged secret', (t) => {
  const f = fixture(t); f.write('note.txt', syntheticToken); f.git('add', 'note.txt'); rmSync(path.join(f.root, 'note.txt'));
  assert.ok(scanRepository(f.root).failures.some((item) => item.startsWith('index/note.txt')));
});
test('an explicitly staged deletion no longer includes the deleted content', (t) => {
  const f = fixture(t); f.write('note.txt', syntheticToken); f.git('add', 'note.txt'); f.git('rm', '--cached', '--quiet', 'note.txt'); rmSync(path.join(f.root, 'note.txt'));
  assert.deepEqual(scanRepository(f.root).failures, []);
});
test('a forbidden staged filename is redacted in reports', (t) => {
  const f = fixture(t); f.write('.env', syntheticToken); f.git('add', '.env');
  const result = scanRepository(f.root);
  assert.ok(result.failures.some((item) => item.includes('[redacted filename]')));
  assert.equal(JSON.stringify(result).includes(syntheticToken), false);
});
test('ignored untracked data is not read; force-tracked ignored data is checked', (t) => {
  const f = fixture(t); f.write('.gitignore', '.env\n'); f.write('.env', syntheticToken);
  assert.deepEqual(scanRepository(f.root).failures, []);
  f.git('add', '--force', '.env');
  assert.ok(scanRepository(f.root).failures.some((item) => item.includes('github-token')));
});
test('final-component links are refused without scanning their target', (t) => {
  const f = fixture(t); const target = path.join(f.parent, 'outside.txt'); writeFileSync(target, syntheticToken);
  try { symlinkSync(target, path.join(f.root, 'linked.txt'), 'file'); }
  catch (error) { if (['EPERM', 'EACCES'].includes(error.code)) { t.skip('OS does not permit synthetic symlink creation.'); return; } throw error; }
  const result = scanRepository(f.root);
  assert.ok(result.failures.some((item) => item.includes('linked')));
  assert.equal(result.failures.some((item) => item.includes('github-token')), false);
  assert.equal(readFileSync(target, 'utf8'), syntheticToken);
});
test('an intermediate directory link cannot expose external file content', (t) => {
  const f = fixture(t); mkdirSync(path.join(f.root, 'dir')); f.write('dir/item.txt', 'safe'); f.git('add', 'dir/item.txt');
  rmSync(path.join(f.root, 'dir'), { recursive: true });
  const outside = path.join(f.parent, 'outside'); mkdirSync(outside); writeFileSync(path.join(outside, 'item.txt'), syntheticToken);
  symlinkSync(outside, path.join(f.root, 'dir'), 'junction');
  const result = scanRepository(f.root);
  assert.ok(result.failures.some((item) => item.startsWith('worktree/dir/item.txt')));
  assert.equal(result.failures.some((item) => item.includes('github-token')), false);
});
test('empty index blobs and files are valid scan inputs', (t) => {
  const f = fixture(t); f.write('empty.txt', ''); f.git('add', 'empty.txt');
  assert.deepEqual(scanRepository(f.root).failures, []);
});
test('oversized input fails closed before scanning', () => {
  assert.throws(() => scanBytes(Buffer.alloc(16 * 1024 * 1024 + 1)), /budget/);
});
test('newly created oversized files are reported, not silently skipped', (t) => {
  const f = fixture(t); f.write('large.txt', Buffer.alloc(16 * 1024 * 1024 + 1, 65));
  assert.ok(scanRepository(f.root).failures.some((item) => item.includes('over-budget')));
});
test('source outside a Git repository cannot produce a clean result', (t) => {
  const f = fixture(t);
  assert.throws(() => scanRepository(f.parent));
});

test('batch reads preserve finding ownership across binary, empty and repeated blobs', (t) => {
  const f = fixture(t);
  f.write('a.txt', Buffer.from([0, 10, 0, 10]));
  f.write('b.txt', '');
  f.write('c.txt', syntheticToken);
  f.write('d.txt', syntheticToken);
  f.git('add', '.');
  f.write('c.txt', 'clean');
  f.write('d.txt', 'clean');
  const result = scanRepository(f.root);
  assert.equal(result.indexFiles, 4);
  assert.deepEqual(result.failures, ['index/c.txt:1: github-token', 'index/d.txt:1: github-token']);
});

test('a renamed staged plan blocks commit without disclosing its path or contents', t => {
  const f = fixture(t);
  f.write('synthetic-title.txt', JSON.stringify({ version: 2, buckets: [], tasks: [{ title: 'fictional' }] }));
  f.git('add', 'synthetic-title.txt');
  f.write('synthetic-title.txt', 'clean');
  assert.deepEqual(scanRepository(f.root).failures, ['index/[redacted filename]: planner-data']);
});

test('the optional pre-commit hook rejects a renamed backup before Git can commit it', { skip: process.platform === 'win32' }, t => {
  const f = fixture(t);
  mkdirSync(path.join(f.root, '.githooks'));
  mkdirSync(path.join(f.root, 'scripts/security'), { recursive: true });
  for (const name of ['.githooks/pre-commit', 'scripts/security/privacy.mjs', 'scripts/security/enable-privacy-hook.mjs']) {
    writeFileSync(path.join(f.root, name), readFileSync(new URL('../../' + name, import.meta.url)), { mode: 0o755 });
  }
  const run = () => execFileSync(process.execPath, ['scripts/security/enable-privacy-hook.mjs'], { cwd: f.root, stdio: 'pipe' });
  f.git('config', 'core.hooksPath', '.existing-hooks');
  assert.throws(run);
  assert.equal(f.git('config', 'core.hooksPath').trim(), '.existing-hooks');
  f.git('config', '--unset', 'core.hooksPath');
  run();
  f.git('add', '.');
  f.git('hook', 'run', 'pre-commit');
  f.write('renamed.txt', JSON.stringify({ tasks: [], buckets: [] }));
  f.git('add', 'renamed.txt');
  assert.throws(() => f.git('hook', 'run', 'pre-commit'), error => error.stderr.includes('planner-data'));
});
