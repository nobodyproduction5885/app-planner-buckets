import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = path => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');

test('every external npm entry has a public registry URL and an integrity pin', () => {
  const { packages } = JSON.parse(read('package-lock.json'));
  assert.ok(Object.keys(packages).length > 1);
  for (const [name, entry] of Object.entries(packages)) {
    if (name === '') continue;
    assert.match(entry.resolved, /^https:\/\/registry\.npmjs\.org\/[^?#]+\.tgz$/, name);
    assert.match(entry.integrity, /^sha512-[A-Za-z0-9+/]{86}==$/, name);
  }
});

test('Cargo locks the app and checksummed crates.io dependencies only', () => {
  const records = read('src-tauri/Cargo.lock').split(/^\[\[package\]\]\s*$/m).slice(1);
  assert.ok(records.length > 1);
  let roots = 0;
  for (const record of records) {
    if (/^name = "planner-buckets"$/m.test(record)) {
      roots++;
      assert.doesNotMatch(record, /^source =/m);
      continue;
    }
    assert.match(record, /^source = "registry\+https:\/\/github\.com\/rust-lang\/crates\.io-index"$/m);
    assert.match(record, /^checksum = "[a-f0-9]{64}"$/m);
  }
  assert.equal(roots, 1);
});

function checkBridgeVersions(pkg, npmLock, cargo, cargoLock) {
  const records = cargoLock.split(/^\[\[package\]\]\s*$/m).slice(1);
  const deps = cargo.split(/^\[dependencies\]\s*$/m)[1]?.split(/^\[/m)[0];
  assert.ok(deps, 'missing native dependencies');
  for (const [web, native] of [
    ['@tauri-apps/api', 'tauri'],
    ['@tauri-apps/plugin-clipboard-manager', 'tauri-plugin-clipboard-manager'],
  ]) {
    const version = pkg.dependencies[web];
    assert.match(version, /^\d+\.\d+\.\d+$/, web);
    assert.equal(npmLock.packages[''].dependencies[web], version, web);
    assert.equal(npmLock.packages['node_modules/' + web].version, version, web);
    const line = deps.split(/\r?\n/).find(row => row.split('=')[0].trim() === native);
    const pin = line?.match(/(?:\{\s*version\s*)?\s*=\s*"=(\d+\.\d+\.\d+)"/)?.[1];
    assert.ok(pin, 'missing exact version for ' + native);
    const locked = records.filter(record => record.split(/\r?\n/).includes('name = "' + native + '"'));
    assert.equal(locked.length, 1, native);
    assert.equal(locked[0].match(/^version = "([^"]+)"/m)?.[1], pin, native);
    assert.equal(version.split('.').slice(0, 2).join('.'), pin.split('.').slice(0, 2).join('.'),
      web + ' and ' + native + ' must use the same major and minor versions');
  }
}

test('desktop JavaScript bridges match their locked Rust runtimes', () => {
  checkBridgeVersions(JSON.parse(read('package.json')), JSON.parse(read('package-lock.json')),
    read('src-tauri/Cargo.toml'), read('src-tauri/Cargo.lock'));
});
