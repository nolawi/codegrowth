#!/usr/bin/env node
// Bumps the version everywhere it lives, so a release is one command:
//
//   npm run bump -- x.y.z              package.json, plugin manifest, the
//                                      docs/usage.md Action pin, CHANGELOG.md,
//                                      then rebuilds docs/index.html (npm run demo)
//   npm run bump -- x.y.z --directory  also directory-plugin/ (frozen: the
//                                      owner approves every change there)
//
// .claude-plugin/marketplace.json has no version field today; if one is
// added (top level or per plugin), it is bumped too.

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SEMVER = /^\d+\.\d+\.\d+$/;

// Replace the first "version": "..." in a JSON text, keeping its formatting.
function setJsonVersion(text, version, path) {
  if (!/"version"\s*:\s*"[^"]*"/.test(text)) throw new Error(`${path} has no "version" field`);
  return text.replace(/"version"(\s*:\s*)"[^"]*"/, `"version"$1"${version}"`);
}

export function bumpVersion(version, { root = ROOT, directory = false, today = new Date().toISOString().slice(0, 10), runDemo } = {}) {
  if (!SEMVER.test(version)) throw new Error(`version must look like x.y.z, got "${version}"`);
  const read = (p) => readFileSync(join(root, p), 'utf8');
  const writes = new Map(); // path -> new text; everything is checked before anything is written
  const plan = (p, text) => writes.set(p, text);

  const pkg = read('package.json');
  const previous = JSON.parse(pkg).version;
  plan('package.json', setJsonVersion(pkg, version, 'package.json'));
  plan('.claude-plugin/plugin.json', setJsonVersion(read('.claude-plugin/plugin.json'), version, '.claude-plugin/plugin.json'));
  if (directory) {
    const p = 'directory-plugin/.claude-plugin/plugin.json';
    plan(p, setJsonVersion(read(p), version, p));
  }
  const marketplace = '.claude-plugin/marketplace.json';
  if (existsSync(join(root, marketplace))) {
    const text = read(marketplace);
    if (/"version"\s*:/.test(text)) {
      plan(marketplace, text.replace(/"version"(\s*:\s*)"[^"]*"/g, `"version"$1"${version}"`));
    }
  }

  const usage = read('docs/usage.md');
  if (!/nolawi\/codegrowth@v\d+\.\d+\.\d+/.test(usage)) {
    throw new Error('docs/usage.md has no nolawi/codegrowth@vx.y.z pin to update');
  }
  plan('docs/usage.md', usage.replace(/nolawi\/codegrowth@v\d+\.\d+\.\d+/g, `nolawi/codegrowth@v${version}`));

  const changelog = read('CHANGELOG.md');
  if (new RegExp(`^## \\[${version.replaceAll('.', '\\.')}\\]`, 'm').test(changelog)) {
    throw new Error(`CHANGELOG.md already has a ## [${version}] section`);
  }
  if (!/^## \[Unreleased\]\s*$/m.test(changelog)) throw new Error('CHANGELOG.md has no ## [Unreleased] section to rename');
  let next = changelog.replace(/^## \[Unreleased\]\n/m, `## [Unreleased]\n\n## [${version}] - ${today}\n`);
  // Keep the compare links at the bottom in step, when they are there.
  next = next.replace(
    new RegExp(`^\\[Unreleased\\]: (\\S+/compare/)v${previous.replaceAll('.', '\\.')}\\.\\.\\.HEAD\\s*$`, 'm'),
    `[Unreleased]: $1v${version}...HEAD\n[${version}]: $1v${previous}...v${version}`,
  );
  plan('CHANGELOG.md', next);

  for (const [p, text] of writes) writeFileSync(join(root, p), text);

  // docs/index.html carries the version twice (softwareVersion and the
  // footer); rebuilding it from the bumped package.json updates both.
  const demo = runDemo || (() => {
    const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const result = spawnSync(npm, ['run', 'demo'], { cwd: root, stdio: 'inherit' });
    if (result.status !== 0) throw new Error('npm run demo failed; docs/index.html was not rebuilt');
  });
  demo();
  return [...writes.keys()];
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const version = args.find((a) => !a.startsWith('--')) || '';
  try {
    const changed = bumpVersion(version, { directory: args.includes('--directory') });
    process.stdout.write(`bumped to ${version}: ${changed.join(', ')}, docs/index.html (rebuilt)\n`);
    if (!args.includes('--directory')) {
      process.stdout.write('directory-plugin/ left alone (frozen; pass --directory with the owner\'s OK)\n');
    }
  } catch (err) {
    process.stderr.write(`bump: ${err.message}\nusage: npm run bump -- x.y.z [--directory]\n`);
    process.exit(1);
  }
}
