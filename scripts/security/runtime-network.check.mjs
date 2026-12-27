import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const sourceRoots = ['src', 'src-tauri/src'];
const sourceExtensions = new Set(['.js', '.jsx', '.ts', '.tsx', '.rs']);
const rules = [
  ['fetch', /\bfetch\s*\(/],
  ['xml-http-request', /\bXMLHttpRequest\b/],
  ['web-socket', /\bWebSocket\b/],
  ['event-source', /\bEventSource\b/],
  ['send-beacon', /\bsendBeacon\s*\(/],
  ['web-transport', /\bWebTransport\b/],
  ['remote-url-literal', /\b(?:https?|wss?):\/\//i],
  ['tauri-http-plugin', /(?:@tauri-apps\/plugin-http|tauri[_-]plugin[_-]http)/i],
  ['rust-network-api', /\b(?:std|tokio)::net\b|\bTcpStream\b|\bUdpSocket\b/],
  ['rust-http-client', /\b(?:reqwest|hyper|ureq|isahc|surf)::/],
];

function walk(directory) {
  const output = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) output.push(...walk(absolute));
    else output.push(absolute);
  }
  return output;
}

export function scanRuntimeText(text) {
  return rules.filter(([, pattern]) => pattern.test(text)).map(([rule]) => rule);
}

function runtimeFiles() {
  return sourceRoots.flatMap((relativeRoot) => walk(path.join(root, relativeRoot)))
    .filter((file) => sourceExtensions.has(path.extname(file)))
    .filter((file) => !/\.(?:test|spec)\.[^.]+$/i.test(file))
    .filter((file) => !file.includes(`${path.sep}test${path.sep}`));
}

function directDependencyViolations() {
  const violations = [];
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  for (const name of ['@tauri-apps/plugin-http', 'axios', 'got', 'ky', 'node-fetch', 'undici']) {
    if (pkg.dependencies?.[name] || pkg.devDependencies?.[name]) violations.push(`package.json:${name}`);
  }
  const cargo = fs.readFileSync(path.join(root, 'src-tauri/Cargo.toml'), 'utf8');
  const dependencies = cargo.match(/\n\[dependencies\]\n([\s\S]*?)(?=\n\[|$)/)?.[1] ?? '';
  for (const name of ['tauri-plugin-http', 'reqwest', 'hyper', 'ureq', 'isahc', 'surf']) {
    if (new RegExp(`^\\s*${name.replaceAll('-', '\\-')}\\s*=`, 'm').test(dependencies)) {
      violations.push(`src-tauri/Cargo.toml:${name}`);
    }
  }
  return violations;
}

test('runtime network guard recognizes outbound primitives', () => {
  for (const sample of [
    'fetch("https://example.invalid")',
    'new XMLHttpRequest()',
    'new WebSocket("wss://example.invalid")',
    'std::net::TcpStream::connect("example.invalid:443")',
    'reqwest::get("https://example.invalid")',
  ]) {
    assert.ok(scanRuntimeText(sample).length > 0);
  }
});

test('production runtime declares no first-party remote-network path', () => {
  const violations = [];
  for (const file of runtimeFiles()) {
    const relative = path.relative(root, file).replaceAll('\\', '/');
    for (const rule of scanRuntimeText(fs.readFileSync(file, 'utf8'))) violations.push(`${relative}: ${rule}`);
  }
  violations.push(...directDependencyViolations());
  assert.deepEqual(
    violations,
    [],
    `First-party remote networking is outside the private Planner Buckets runtime policy. Review these rule/path findings without logging source values:\n${violations.join('\n')}`,
  );
});
