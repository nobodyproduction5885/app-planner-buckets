import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Local private-build policy. The legacy filename is retained for command compatibility. */
export function validatePrivateBuild(config) {
  const { pkg, npmLock, tauri, releaseTauri, cargo, cargoLock, capability, nativeEntry, updater, automation } = config;
  const fail = (message) => { throw new Error(message); };
  const cargoPackage = cargo.split(/(?=^[ \t]*\[)/m)
    .find(table => /^[ \t]*\[package\][ \t]*(?:#[^\r\n]*)?\r?$/m.test(table));
  const cargoName = cargoPackage?.match(/^[ \t]*name[ \t]*=[ \t]*"([^"]+)"[ \t]*(?:#[^\r\n]*)?\r?$/m)?.[1];
  const cargoVersion = cargoPackage?.match(/^[ \t]*version[ \t]*=[ \t]*"([^"]+)"[ \t]*(?:#[^\r\n]*)?\r?$/m)?.[1];
  if (pkg.private !== true) fail('The npm package must remain private.');
  const expectedDesktopBuild = 'npm run security:environment && npm run release:check && node scripts/release/build-private-desktop.mjs';
  const expectedBuild = 'npm run security:environment && tsc -b && vite build && npm run verify:production-assets';
  if (pkg.scripts?.['desktop:build'] !== expectedDesktopBuild
    || pkg.scripts?.['package:privacy'] !== 'node scripts/security/package-privacy.mjs'
    || pkg.scripts?.build !== expectedBuild
    || pkg.scripts?.['verify:production-assets'] !== 'node scripts/security/production-assets.mjs') {
    fail('Private desktop builds must retain compiler path normalization, packaged privacy, and production DevTools exclusion.');
  }
  if (!cargoVersion || cargoName !== pkg.name || pkg.name !== 'planner-buckets' || pkg.version !== tauri.version || pkg.version !== cargoVersion
    || (releaseTauri.version !== undefined && releaseTauri.version !== pkg.version)) fail('Application version identity mismatch.');
  const npmRoot = npmLock?.packages?.[''];
  if (npmLock?.name !== pkg.name || npmLock?.version !== pkg.version
    || npmRoot?.name !== pkg.name || npmRoot?.version !== pkg.version) {
    fail('Application npm lockfile identity mismatch.');
  }
  // Cargo.lock is Cargo-generated. Match only the exact application package
  // record; unrelated dependency versions must not be used as app identity.
  const cargoRoots = typeof cargoLock === 'string'
    ? cargoLock.split(/^\[\[package\]\][ \t]*\r?$/m).slice(1)
      .filter((record) => /^name[ \t]*=[ \t]*"planner-buckets"[ \t]*\r?$/m.test(record))
    : [];
  const lockedVersion = cargoRoots[0]?.match(/^version[ \t]*=[ \t]*"([^"]+)"[ \t]*\r?$/m)?.[1];
  if (cargoRoots.length !== 1 || lockedVersion !== pkg.version) fail('Application Cargo lockfile identity mismatch.');
  if (tauri.identifier !== 'com.nobodyworld.plannerbuckets') fail('Preserve the installed application and data identity.');
  if (tauri.app?.withGlobalTauri !== false) fail('Global Tauri access must remain disabled.');
  if (tauri.plugins?.updater || tauri.bundle?.createUpdaterArtifacts === true || releaseTauri.bundle?.createUpdaterArtifacts !== false) {
    fail('Private builds must not configure signed updater artifacts or a trust key.');
  }
  if (automation.length) fail('Unapproved automation is prohibited in private builds.');
  const permissions = ['clipboard-manager:allow-write-text', 'core:event:allow-listen', 'core:event:allow-unlisten'];
  if (capability.remote || JSON.stringify(capability.windows) !== JSON.stringify(['main'])
    || !Array.isArray(capability.permissions) || capability.permissions.length !== permissions.length
    || !permissions.every((permission) => capability.permissions.includes(permission))) {
    fail('The main capability must remain narrowly scoped to clipboard writes and close-handshake listeners.');
  }
  const csp = tauri.app?.security?.csp;
  const devCsp = tauri.app?.security?.devCsp;
  if (typeof csp !== 'string' || typeof devCsp !== 'string') fail('Production and development CSPs must be explicit.');
  const connect = csp.match(/(?:^|;)\s*connect-src\s+([^;]+)/)?.[1].trim().split(/\s+/) ?? [];
  if (!connect.length || connect.some((source) => !["'self'", 'ipc:', 'http://ipc.localhost'].includes(source))) {
    fail('Production WebView network access must be limited to local Tauri IPC.');
  }
  if (csp.includes('unsafe-eval') || !csp.includes("script-src 'self'") || !csp.includes("object-src 'none'")) fail('Production CSP was weakened.');
  const devConnect = devCsp.match(/(?:^|;)\s*connect-src\s+([^;]+)/)?.[1].trim().split(/\s+/) ?? [];
  const allowedDevConnect = new Set([
    "'self'",
    'ipc:',
    'http://ipc.localhost',
    'http://localhost:5173',
    'ws://localhost:5173',
    'http://localhost:8097',
    'ws://localhost:8097',
  ]);
  if (!devConnect.length || devConnect.some((source) => !allowedDevConnect.has(source))) {
    fail('Development WebView network access must remain limited to Tauri IPC and approved loopback tools.');
  }
  const devScripts = devCsp.match(/(?:^|;)\s*script-src\s+([^;]+)/)?.[1].trim().split(/\s+/) ?? [];
  if (!devScripts.length || devScripts.some((source) => !["'self'", 'http://localhost:8097'].includes(source))) {
    fail('Development scripts must remain local except for the opt-in loopback React DevTools connector.');
  }
  if (!devConnect.includes('http://localhost:5173') || !devConnect.includes('ws://localhost:5173')) {
    fail('Development CSP must retain the explicit loopback development port.');
  }
  if (nativeEntry.includes('tauri_plugin_updater') || /UpdaterExt|download_and_install|option_env!|https?:\/\//.test(updater)) {
    fail('The private native update bridge must not register or reach the network updater.');
  }
  if (!updater.includes('reject_private_update()') || !updater.includes('"configured": false') || !updater.includes('"available": false')) {
    fail('The compatibility update commands must fail closed.');
  }
  return pkg.version;
}

// Review the workflow and update its digest together when CI changes.
export function approvedCi(name, source) {
  if (name !== 'ci.yml') return false;
  return createHash('sha256').update(source.replaceAll('\r\n', '\n')).digest('hex')
    === 'cbde035261b8b5bb2cece3aa6adf1a48ba860c744cdea37fa22e00689dd71497';
}

export function checkPrivateBuild(root) {
  const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');
  const json = (name) => JSON.parse(read(name));
  const workflowRoot = path.join(root, '.github/workflows');
  const automation = fs.existsSync(workflowRoot)
    ? fs.readdirSync(workflowRoot).filter((name) => /\.ya?ml$/i.test(name))
      .filter((name) => !approvedCi(name, read('.github/workflows/' + name))) : [];
  for (const name of ['.github/dependabot.yml', '.github/dependabot.yaml']) {
    if (fs.existsSync(path.join(root, name))) automation.push(name);
  }
  return validatePrivateBuild({
    pkg: json('package.json'), npmLock: json('package-lock.json'), tauri: json('src-tauri/tauri.conf.json'),
    releaseTauri: json('src-tauri/tauri.release.conf.json'), cargo: read('src-tauri/Cargo.toml'),
    cargoLock: read('src-tauri/Cargo.lock'),
    capability: json('src-tauri/capabilities/default.json'), nativeEntry: read('src-tauri/src/lib.rs'),
    updater: read('src-tauri/src/desktop_updater.rs'), automation,
  });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const version = checkPrivateBuild(fileURLToPath(new URL('../../', import.meta.url)));
    console.log(`Private build configuration PASS for Planner Buckets ${version}. No release was created or signed.`);
  } catch { console.error('Private build configuration FAIL. Review version identity, updater isolation, capabilities, CSP, and approved CI digest.'); process.exitCode = 1; }
}
