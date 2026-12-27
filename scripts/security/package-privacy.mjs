import {
  lstatSync,
  readFileSync,
  readdirSync,
  statSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanText } from './privacy.mjs';

const MAX_ARTIFACT_BYTES = 128 * 1024 * 1024;
const MAX_SCAN_CHUNK_CHARS = 8 * 1024 * 1024;
const MIN_PRINTABLE = 4;

function *asciiStrings(bytes) {
  let start = -1;
  for (let index = 0; index <= bytes.length; index += 1) {
    const value = index < bytes.length ? bytes[index] : 0;
    const printable = value >= 0x20 && value <= 0x7e;
    if (printable && start < 0) start = index;
    if (!printable && start >= 0) {
      if (index - start >= MIN_PRINTABLE) yield bytes.subarray(start, index).toString('ascii');
      start = -1;
    }
  }
}

function *utf16LeStrings(bytes, offset) {
  let text = '';
  for (let index = offset; index + 1 < bytes.length; index += 2) {
    const low = bytes[index];
    const high = bytes[index + 1];
    if (high === 0 && low >= 0x20 && low <= 0x7e) {
      text += String.fromCharCode(low);
      continue;
    }
    if (text.length >= MIN_PRINTABLE) yield text;
    text = '';
  }
  if (text.length >= MIN_PRINTABLE) yield text;
}

export function scanPrintableBinaryStrings(bytes) {
  if (!Buffer.isBuffer(bytes)) throw new TypeError('Packaged artifact input must be a Buffer.');
  if (bytes.length > MAX_ARTIFACT_BYTES) throw new Error('Packaged artifact exceeds binary privacy scan budget.');
  const counts = new Map();
  let chunk = '';
  const flush = () => {
    if (!chunk) return;
    for (const { rule } of scanText(chunk)) counts.set(rule, (counts.get(rule) ?? 0) + 1);
    chunk = '';
  };
  for (const source of [asciiStrings(bytes), utf16LeStrings(bytes, 0), utf16LeStrings(bytes, 1)]) {
    for (const text of source) {
      if (chunk.length + text.length + 1 > MAX_SCAN_CHUNK_CHARS) flush();
      chunk += text + '\n';
    }
  }
  flush();
  return [...counts].map(([rule, count]) => ({ rule, count }));
}

function readArtifact(file) {
  const observed = lstatSync(file);
  if (!observed.isFile() || observed.isSymbolicLink() || observed.size > MAX_ARTIFACT_BYTES) {
    throw new Error('Packaged artifact is linked, non-regular, or over budget.');
  }
  const bytes = readFileSync(file);
  const after = statSync(file);
  if (bytes.length !== observed.size || after.size !== observed.size || after.mtimeMs !== observed.mtimeMs) {
    throw new Error('Packaged artifact changed during privacy inspection.');
  }
  return bytes;
}

export function resolvePackagedArtifacts(root, environment = process.env) {
  const cargo = readFileSync(path.join(root, 'src-tauri', 'Cargo.toml'), 'utf8');
  const packageName = cargo.match(/^name\s*=\s*"([^"]+)"/m)?.[1];
  if (!packageName) throw new Error('Could not resolve native package name.');
  const target = path.resolve(root, 'src-tauri', environment.CARGO_TARGET_DIR || 'target');
  const app = path.join(target, 'release', `${packageName}.exe`);
  const nsis = path.join(target, 'release', 'bundle', 'nsis');
  const installers = readdirSync(nsis).filter((name) => /-setup\.exe$/i.test(name));
  if (installers.length !== 1) throw new Error('Expected exactly one NSIS setup executable.');
  return [
    { role: 'app-executable', file: app },
    { role: 'nsis-installer', file: path.join(nsis, installers[0]) },
  ];
}

export function checkPackagedArtifactPrivacy(root, environment = process.env) {
  const results = resolvePackagedArtifacts(root, environment).map(({ role, file }) => ({
    role,
    findings: scanPrintableBinaryStrings(readArtifact(file)),
  }));
  const failures = results.flatMap(({ role, findings }) =>
    findings.map(({ rule, count }) => ({ role, rule, count })));
  return { results, failures };
}

function main() {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const report = checkPackagedArtifactPrivacy(root);
  for (const { role, rule, count } of report.failures) {
    console.error(`Package privacy FAIL: ${role}: ${rule} (${count} binary-string chunk(s)).`);
  }
  if (report.failures.length) {
    process.exitCode = 1;
    return;
  }
  console.log('Package privacy: PASS; app executable and NSIS installer printable ASCII/UTF-16LE strings checked.');
  console.log('This is a bounded string-pattern check, not decompression, pixel review, or proof that every private value is absent.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); }
  catch {
    console.error('Package privacy check could not complete. No clean artifact result is recorded.');
    process.exitCode = 1;
  }
}
