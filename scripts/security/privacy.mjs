import { execFileSync } from 'node:child_process';
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_FILE_BYTES = 16 * 1024 * 1024;
const MAX_TOTAL_BYTES = 128 * 1024 * 1024;
const MAX_FILES = 10000;
const rules = [
  ['personal-windows-path', /\b[A-Z]:[\\/]+Users[\\/]+(?!<[^>]+>)[^\s\\/"'<>`]+/i],
  ['personal-unix-path', /\/(?:home|Users)\/(?!<[^>]+>)[^\s/"'<>`]+/],
  ['machine-workspace-path', /\b[A-Z]:[\\/]+(?:tmp|temp|work|workspace|repos|Documents|Desktop)[\\/]+[^\s"'<>`]+/i],
  ['windows-account-sid', /\bS-1-5-21-(?:\d+-){2,}\d+\b/],
  ['private-key-block', /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY(?: BLOCK)?-----/],
  ['github-token', /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/],
  ['api-secret', /\bsk-(?:proj-)?[A-Za-z0-9_-]{32,}\b/],
  ['cloud-access-key', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
  ['credentialed-url', /https?:\/\/[^/\s:@<>]+:[^/\s@<>]+@/i],
  ['literal-npm-credential', /(?:_authToken|_password)\s*=\s*(?!\$\{|<)[^\s]+/],
  ['bearer-credential', /\bBearer\s+(?!<|\$)[A-Za-z0-9._~+/-]{24,}/],
  ['private-tooling-identifier', new RegExp(['dev', 'powershell', 'toolkit'].join('-'), 'i')],
];

function decodeEscapes(text) {
  return text
    .replace(/(?:%[\da-f]{2})+/gi, (encoded) => {
      try { return decodeURIComponent(encoded); } catch { return encoded; }
    })
    .replace(/\\(?:u([\da-f]{4})|x([\da-f]{2}))/gi, (_match, unicode, hex) => String.fromCharCode(parseInt(unicode ?? hex, 16)))
    .replace(/&#(?:x([\da-f]+)|(\d+));/gi, (match, hex, decimal) => {
      const point = parseInt(hex ?? decimal, hex ? 16 : 10);
      return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : match;
    });
}

// Detect renamed full workspaces, exchanges, recovery files and encrypted backups.
// A finding deliberately contains neither file content nor user-controlled fields.
function containsPlannerData(text) {
  if (!/^\s*[\[{]/.test(text)) return false;
  let root;
  try { root = JSON.parse(text); } catch { return false; }
  const pending = [root];
  while (pending.length) {
    const item = pending.pop();
    if (!item || typeof item !== 'object') continue;
    if ((typeof item.format === 'string' && /^bsp-planner-/.test(item.format))
      || (Array.isArray(item.tasks) && (Array.isArray(item.buckets) || item.bucket))
      || (item.backupVersion === 1 && typeof item.directory === 'string')) return true;
    for (const value of Object.values(item)) if (value && typeof value === 'object') pending.push(value);
  }
  return false;
}

/** Report every affected source line, never the matched value. */
export function scanText(text) {
  if (typeof text !== 'string') throw new TypeError('Privacy input must be text.');
  if (text.length > MAX_FILE_BYTES) throw new Error('Privacy input exceeds scan budget.');
  const findings = new Map();
  if (containsPlannerData(text)) findings.set('planner-data', { rule: 'planner-data', line: 1 });
  for (const [index, original] of text.split('\n').entries()) {
    let variant = original;
    for (let pass = 0; pass < 4; pass += 1) {
      for (const [rule, pattern] of rules) {
        if (pattern.test(variant)) findings.set(`${rule}:${index + 1}`, { rule, line: index + 1 });
      }
      const decoded = decodeEscapes(variant);
      if (decoded === variant) break;
      variant = decoded;
    }
  }
  return [...findings.values()];
}

/** Text encodings are decoded consistently for files, the index, and stdin. */
export function scanBytes(bytes) {
  if (!Buffer.isBuffer(bytes)) throw new TypeError('Privacy bytes must be a Buffer.');
  if (bytes.length > MAX_FILE_BYTES) throw new Error('Privacy input exceeds scan budget.');
  const be = bytes[0] === 0xfe && bytes[1] === 0xff;
  const le = bytes[0] === 0xff && bytes[1] === 0xfe;
  if (be || le) {
    if (bytes.length % 2) throw new Error('Malformed UTF-16 input.');
    return { binary: false, findings: scanText(new TextDecoder(be ? 'utf-16be' : 'utf-16le', { fatal: true }).decode(bytes)) };
  }
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { /* Binary string scan below. */ }
  if (text !== undefined && !bytes.includes(0)) return { binary: false, findings: scanText(text) };
  const findings = new Map();
  const swapped = Buffer.from(bytes.subarray(0, bytes.length - bytes.length % 2)).swap16();
  for (const value of [bytes.toString('utf8'), bytes.toString('utf16le'), swapped.toString('utf16le')]) {
    for (const finding of scanText(value)) findings.set(`${finding.rule}:${finding.line}`, finding);
  }
  return { binary: true, findings: [...findings.values()] };
}

export function sensitiveFilename(name) {
  const normalized = name.replaceAll('\\', '/');
  const base = path.posix.basename(normalized);
  return (/^\.env(?:\.|$)/i.test(base) && !/^\.env\.(?:example|template)$/i.test(base))
    || /\.(?:pem|key|pfx|p12|kdbx|sqlite3?|db|exe|msi|dmp)$/i.test(base)
    || /^(?:bsp-planner-|bucket-planner-|planner-v2(?:\.|$)|routine-\d{4}-|operation-|corrupt-primary-)/i.test(base)
    || /^(?:planner-backup-|planner-storage\.lock$|restore-recovery\.json$|migration-v1\.complete$)/i.test(base)
    || /\.planner-backup$/i.test(base);
}

export function assertSecretFreeEnvironment(environment) {
  for (const name of ['TAURI_SIGNING_PRIVATE_KEY', 'TAURI_SIGNING_PRIVATE_KEY_PASSWORD', 'GH_TOKEN', 'GITHUB_TOKEN', 'NPM_TOKEN']) {
    if (environment[name]) throw new Error(`Remove ${name} from the build/test process environment. Its value was not logged.`);
  }
}

function git(root, args, maxBuffer = MAX_FILE_BYTES, input) {
  return execFileSync('git', ['--no-replace-objects', '--no-optional-locks', '-c', 'core.fsmonitor=false', '-C', root, ...args], {
    input, maxBuffer, timeout: 30000, stdio: [input ? 'pipe' : 'ignore', 'pipe', 'pipe'],
  });
}

/** Bound reads on the opened handle; refuse links, special files, and changed files. */
function readWorkingFile(root, name, remaining) {
  const components = name.split('/');
  if (components.some((part) => !part || part === '.' || part === '..') || path.isAbsolute(name)) throw new Error('unsafe path');
  let current = root;
  let observed;
  for (const [index, component] of components.entries()) {
    current = path.join(current, component);
    observed = lstatSync(current);
    if (observed.isSymbolicLink() || (index < components.length - 1 && !observed.isDirectory())) throw new Error('link or special file');
  }
  if (!observed.isFile() || observed.size > Math.min(MAX_FILE_BYTES, remaining)) throw new Error('file exceeds budget or is not regular');
  const fd = openSync(current, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const opened = fstatSync(fd);
    if (!opened.isFile() || opened.dev !== observed.dev || opened.ino !== observed.ino || opened.size > Math.min(MAX_FILE_BYTES, remaining)) throw new Error('file changed');
    const resolved = path.relative(root, realpathSync(current));
    if (resolved === '..' || resolved.startsWith(`..${path.sep}`) || path.isAbsolute(resolved)) throw new Error('path escaped root');
    const limit = Math.min(MAX_FILE_BYTES, remaining);
    const chunks = [];
    const buffer = Buffer.alloc(64 * 1024);
    let length = 0;
    for (;;) {
      const count = readSync(fd, buffer, 0, Math.min(buffer.length, limit - length + 1), null);
      if (!count) break;
      length += count;
      if (length > limit) throw new Error('file grew beyond budget');
      chunks.push(Buffer.from(buffer.subarray(0, count)));
    }
    const after = fstatSync(fd);
    if (length !== opened.size || after.size !== opened.size || after.mtimeMs !== opened.mtimeMs || after.ctimeMs !== opened.ctimeMs) throw new Error('file changed during scan');
    return Buffer.concat(chunks, length);
  } finally { closeSync(fd); }
}

export function scanRepository(directory) {
  const root = realpathSync(directory);
  const indexBefore = git(root, ['ls-files', '--stage', '-z']);
  const untrackedBefore = git(root, ['ls-files', '--others', '--exclude-standard', '-z']);
  const entries = indexBefore.toString('utf8').split('\0').filter(Boolean).map((entry) => {
    const match = /^(\d+) ([\da-f]{40,64}) ([0-3])\t([\s\S]+)$/.exec(entry);
    if (!match) throw new Error('Unsupported index inventory.');
    return { mode: match[1], oid: match[2], stage: match[3], name: match[4] };
  });
  const names = new Set([...entries.map(({ name }) => name), ...untrackedBefore.toString('utf8').split('\0').filter(Boolean)]);
  if (names.size > MAX_FILES || entries.length > MAX_FILES) throw new Error('File inventory exceeds scan budget.');
  const failures = [];
  let textFiles = 0;
  let binaryFiles = 0;
  let indexFiles = 0;
  let used = 0;
  const inspect = (bytes, label) => {
    used += bytes.length;
    if (used > MAX_TOTAL_BYTES) throw new Error('Repository exceeds scan budget.');
    const result = scanBytes(bytes);
    if (result.binary) binaryFiles += 1; else textFiles += 1;
    if (result.findings.some(item => item.rule === 'planner-data')) {
      failures.push(label.split('/')[0] + '/[redacted filename]: planner-data');
      return;
    }
    for (const { rule, line } of result.findings) failures.push(`${label}:${line}: ${rule}${result.binary ? ' (binary string)' : ''}`);
  };
  const labelFor = (name) => scanText(name).length || sensitiveFilename(name)
    ? '[redacted filename]' : name.replace(/[\x00-\x1f\x7f]/g, '?');
  // Request immutable index IDs in bounded batches. Verify every header and
  // separator so binary contents cannot shift the attribution of a finding.
  const regular = [];
  for (const entry of entries) {
    const label = 'index/' + labelFor(entry.name);
    if (entry.stage !== '0' || !['100644', '100755'].includes(entry.mode)) {
      failures.push(label + ': unmerged or non-regular index entry');
      continue;
    }
    if (scanText(entry.name).length || sensitiveFilename(entry.name)) failures.push(label + ': forbidden filename or artifact');
    regular.push({ oid: entry.oid, label });
  }
  const request = rows => rows.map(row => row.oid + '\n').join('');
  if (regular.length) {
    const headers = git(root, ['cat-file', '--batch-check'], regular.length * 100, request(regular)).toString('ascii').split('\n');
    if (headers.pop() !== '' || headers.length !== regular.length) throw new Error('Invalid index inventory response.');
    let batch = [];
    let budget = 0;
    const flush = () => {
      if (!batch.length) return;
      const bytes = git(root, ['cat-file', '--batch'], budget, request(batch));
      let offset = 0;
      for (const { header, size, label } of batch) {
        const start = offset + header.length;
        const end = start + size;
        if (!bytes.subarray(offset, start).equals(header) || bytes[end] !== 10) throw new Error('Index blob framing mismatch.');
        inspect(bytes.subarray(start, end), label);
        indexFiles++;
        offset = end + 1;
      }
      if (offset !== bytes.length) throw new Error('Unexpected index data.');
      batch = [];
      budget = 0;
    };
    let remaining = MAX_TOTAL_BYTES;
    for (const [i, row] of regular.entries()) {
      const match = /^([\da-f]+) blob (\d+)$/.exec(headers[i]);
      if (!match || match[1] !== row.oid) throw new Error('Unexpected index object.');
      const size = Number(match[2]);
      if (!Number.isSafeInteger(size) || size > MAX_FILE_BYTES || size > remaining) {
        failures.push(row.label + ': exceeds scan budget');
        continue;
      }
      const header = Buffer.from(headers[i] + '\n');
      if (budget + size + header.length + 1 > MAX_FILE_BYTES) flush();
      batch.push({ ...row, header, size });
      budget += header.length + size + 1;
      remaining -= size;
    }
    flush();
  }
  for (const name of names) {
    const label = `worktree/${labelFor(name)}`;
    if (scanText(name).length || sensitiveFilename(name)) failures.push(`${label}: forbidden filename or artifact`);
    try { inspect(readWorkingFile(root, name, MAX_TOTAL_BYTES - used), label); }
    catch (error) {
      if (error.code === 'ENOENT') continue; // The index, if present, was checked independently.
      failures.push(`${label}: unreadable, changed, linked, malformed, or over-budget file`);
    }
  }
  if (!indexBefore.equals(git(root, ['ls-files', '--stage', '-z'])) || !untrackedBefore.equals(git(root, ['ls-files', '--others', '--exclude-standard', '-z']))) {
    failures.push('Repository inventory changed during scan; run the check again before committing.');
  }
  return { textFiles, binaryFiles, indexFiles, failures: [...new Set(failures)] };
}

function main() {
  assertSecretFreeEnvironment(process.env);
  if (process.argv[2] === '--environment' && process.argv.length === 3) {
    console.log('Build environment credential guard: PASS.'); return;
  }
  if (process.argv[2] === '--stdin' && process.argv.length === 3) {
    const chunks = [];
    const buffer = Buffer.alloc(64 * 1024);
    let length = 0;
    for (;;) {
      const count = readSync(0, buffer);
      if (!count) break;
      length += count;
      if (length > MAX_FILE_BYTES) throw new Error('Privacy input exceeds scan budget.');
      chunks.push(Buffer.from(buffer.subarray(0, count)));
    }
    const result = scanBytes(Buffer.concat(chunks, length));
    for (const finding of result.findings) console.error(`Input line ${finding.line}: ${finding.rule}`);
    if (result.findings.length) process.exitCode = 1;
    else console.log('Input privacy patterns: PASS. Manual review is still required; binary strings are not a pixel/archive scan.');
    return;
  }
  if (process.argv.length !== 2) throw new Error('Usage: node scripts/security/privacy.mjs [--stdin|--environment]');
  const result = scanRepository(fileURLToPath(new URL('../../', import.meta.url)));
  for (const failure of result.failures) console.error(failure);
  console.log(`Privacy patterns: ${result.failures.length ? 'FAIL' : 'PASS'}; ${result.indexFiles} index blobs; ${result.textFiles} text and ${result.binaryFiles} binary-string scans.`);
  console.log('Scope excludes history, ignored untracked data, discussion revisions, remote artifacts, and screenshot pixels. This is not a sandbox against concurrent hostile filesystem changes.');
  if (result.failures.length) process.exitCode = 1;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); }
  catch { console.error('Privacy check could not complete. No clean result is recorded; inspect locally without sharing raw diagnostics.'); process.exitCode = 1; }
}
