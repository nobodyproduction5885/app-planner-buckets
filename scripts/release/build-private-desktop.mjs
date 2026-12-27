import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { assertSecretFreeEnvironment } from '../security/privacy.mjs';
import { checkPackagedArtifactPrivacy } from '../security/package-privacy.mjs';

const UNIT_SEPARATOR = '\x1f';

function variants(value) {
  if (!value || typeof value !== 'string') return [];
  const resolved = path.resolve(value);
  const values = [resolved];
  const forward = resolved.replaceAll('\\', '/');
  if (forward !== resolved) values.push(forward);
  return values;
}

export function buildRemapRustFlags(root, environment) {
  for (const name of ['RUSTFLAGS', 'CARGO_ENCODED_RUSTFLAGS', 'CARGO_BUILD_RUSTFLAGS']) {
    if (environment[name]) throw new Error(`${name} must be unset for the normalized private desktop build.`);
  }
  const prefixes = [];
  const add = (value, replacement) => {
    for (const candidate of variants(value)) {
      if (!prefixes.some(([from]) => from === candidate)) prefixes.push([candidate, replacement]);
    }
  };
  add(environment.USERPROFILE ?? environment.HOME, '/nw/user');
  add(environment.CARGO_HOME, '/nw/cargo');
  add(environment.RUSTUP_HOME, '/nw/rustup');
  add(environment.TEMP, '/nw/temp');
  add(environment.TMP, '/nw/temp');
  add(root, '/nw/repo');
  if (environment.CARGO_TARGET_DIR) add(path.resolve(root, 'src-tauri', environment.CARGO_TARGET_DIR), '/nw/target');
  return prefixes
    .map(([from, to]) => `--remap-path-prefix=${from}=${to}`)
    .join(UNIT_SEPARATOR);
}

export function resolveTauriCli(root) {
  const require = createRequire(import.meta.url);
  const packageJson = require.resolve('@tauri-apps/cli/package.json', { paths: [root] });
  const pkg = JSON.parse(readFileSync(packageJson, 'utf8'));
  const bin = typeof pkg.bin === 'string' ? pkg.bin : pkg.bin?.tauri;
  if (!bin) throw new Error('Could not resolve the installed Tauri CLI entry point.');
  return path.resolve(path.dirname(packageJson), bin);
}

export function runPrivateDesktopBuild(root, environment = process.env) {
  assertSecretFreeEnvironment(environment);
  const cli = resolveTauriCli(root);
  const childEnvironment = {
    ...environment,
    CARGO_ENCODED_RUSTFLAGS: buildRemapRustFlags(root, environment),
  };
  const result = spawnSync(process.execPath, [cli, 'build'], {
    cwd: root,
    env: childEnvironment,
    stdio: 'inherit',
    shell: false,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Tauri build failed with exit code ${result.status ?? 'unknown'}.`);
  const privacy = checkPackagedArtifactPrivacy(root, childEnvironment);
  if (privacy.failures.length) throw new Error('Packaged desktop artifact failed the binary-string privacy gate.');
  return privacy;
}

function main() {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  runPrivateDesktopBuild(root);
  console.log('Private desktop build and packaged-artifact privacy gate: PASS.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); }
  catch {
    console.error('Private desktop build failed. Inspect local build/privacy evidence without sharing raw paths or strings.');
    process.exitCode = 1;
  }
}
