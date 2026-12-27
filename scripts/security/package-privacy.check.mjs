import assert from 'node:assert/strict';
import { test } from 'node:test';
import path from 'node:path';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { buildRemapRustFlags } from '../release/build-private-desktop.mjs';
import { resolvePackagedArtifacts, scanPrintableBinaryStrings } from './package-privacy.mjs';

const syntheticWindowsPath = ['C:', 'Users', 'synthetic-person', 'Documents', 'repo', 'src', 'main.rs']
  .join(String.fromCharCode(92));

test('packaged binary scan detects synthetic ASCII and UTF-16LE personal paths', () => {
  const ascii = scanPrintableBinaryStrings(Buffer.from(`prefix ${syntheticWindowsPath} suffix`, 'utf8'));
  assert.ok(ascii.some(({ rule }) => rule === 'personal-windows-path'));
  const utf16 = scanPrintableBinaryStrings(Buffer.from(`prefix ${syntheticWindowsPath} suffix`, 'utf16le'));
  assert.ok(utf16.some(({ rule }) => rule === 'personal-windows-path'));
  const oddAligned = scanPrintableBinaryStrings(Buffer.concat([
    Buffer.from([0xff]),
    Buffer.from(`prefix ${syntheticWindowsPath} suffix`, 'utf16le'),
  ]));
  assert.ok(oddAligned.some(({ rule }) => rule === 'personal-windows-path'));
});

test('packaged binary scan accepts clean remapped printable strings', () => {
  assert.deepEqual(scanPrintableBinaryStrings(Buffer.from('Planner Buckets /nw/repo/src/main.rs', 'utf8')), []);
});

test('private desktop build emits repo, user and temp remaps', () => {
  const root = path.resolve('synthetic-workspace', 'app-planner-buckets');
  const user = path.resolve('synthetic-user');
  const temp = path.resolve('synthetic-temp');
  const flags = buildRemapRustFlags(root, { USERPROFILE: user, TEMP: temp });
  assert.ok(flags.includes(`--remap-path-prefix=${user}=/nw/user`));
  assert.ok(flags.includes(`--remap-path-prefix=${temp}=/nw/temp`));
  assert.ok(flags.includes(`--remap-path-prefix=${root}=/nw/repo`));
});

test('private desktop build refuses caller-owned Rust flags', () => {
  for (const name of ['RUSTFLAGS', 'CARGO_ENCODED_RUSTFLAGS', 'CARGO_BUILD_RUSTFLAGS']) {
    assert.throws(
      () => buildRemapRustFlags(path.resolve('repo'), { [name]: '-C target-cpu=native' }),
      /must be unset/,
    );
  }
});

test('package privacy resolves the two artifacts from the selected Cargo target', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'planner-package-'));
  try {
    const native = path.join(root, 'src-tauri');
    mkdirSync(native);
    writeFileSync(path.join(native, 'Cargo.toml'), '[package]\nname = "planner-buckets"\n');
    const selected = path.join(root, 'short-target');
    const nsis = path.join(selected, 'release', 'bundle', 'nsis');
    mkdirSync(nsis, { recursive: true });
    const installer = path.join(nsis, 'synthetic-setup.exe');
    writeFileSync(installer, '');
    const expected = [path.join(selected, 'release', 'planner-buckets.exe'), installer];
    for (const target of [selected, path.relative(native, selected)]) {
      assert.deepEqual(resolvePackagedArtifacts(root, { CARGO_TARGET_DIR: target }).map(x => x.file), expected);
    }
    assert.throws(() => resolvePackagedArtifacts(root, {}));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
