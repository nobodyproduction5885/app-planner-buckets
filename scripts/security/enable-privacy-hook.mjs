import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync } from 'node:fs';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
let existing;
try { existing = git('config', '--get', 'core.hooksPath'); }
catch (error) { if (error.status !== 1) throw error; }
if (existing !== undefined && existing !== '.githooks') throw new Error('Keep your existing hooks and add the privacy check manually.');
if (existing === undefined) {
  const hooks = git('rev-parse', '--git-path', 'hooks');
  const { readdirSync } = await import('node:fs');
  try {
    if (readdirSync(hooks).some(name => !name.endsWith('.sample'))) throw new Error('Existing hooks detected. No configuration changed.');
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
}
if (!lstatSync('.githooks').isDirectory() || !lstatSync('.githooks/pre-commit').isFile()
    || readFileSync('.githooks/pre-commit', 'utf8') !== '#!/bin/sh\nset -eu\nexec node scripts/security/privacy.mjs\n') {
  throw new Error('Unexpected hook. No configuration changed.');
}
git('config', '--local', 'core.hooksPath', '.githooks');
console.log('Planner privacy check enabled for local commits.');
