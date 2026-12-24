#!/usr/bin/env node
// Prints the CHANGELOG.md section for a version, for the release workflow.
// Fails if the version is missing from CHANGELOG.md, package.json, either
// plugin.json, docs/index.html or the docs/usage.md Action pin.
//
//   node scripts/release-notes.js v0.1.0

import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

export function releaseNotes(changelog, version) {
  const lines = changelog.replace(/\r\n/g, '\n').split('\n');
  const start = lines.findIndex((l) => l.startsWith(`## [${version}]`));
  if (start === -1) return null;
  let end = lines.findIndex((l, i) => i > start && (l.startsWith('## [') || /^\[[^\]]+\]: /.test(l)));
  if (end === -1) end = lines.length;
  return lines.slice(start + 1, end).join('\n').trim();
}

export function checkVersions(version, root = ROOT) {
  const problems = [];
  const manifests = ['package.json', '.claude-plugin/plugin.json', 'directory-plugin/.claude-plugin/plugin.json'];
  // marketplace.json has no version field today; check it if one is added.
  const marketplace = '.claude-plugin/marketplace.json';
  if (existsSync(join(root, marketplace))
    && /"version"\s*:/.test(readFileSync(join(root, marketplace), 'utf8'))) manifests.push(marketplace);
  for (const p of manifests) {
    if (!existsSync(join(root, p))) continue;
    const text = readFileSync(join(root, p), 'utf8');
    for (const [, v] of text.matchAll(/"version"\s*:\s*"([^"]*)"/g)) {
      if (v !== version) problems.push(`${p} has version ${v}, tag is ${version}`);
      if (p !== marketplace) break; // only the top-level version in a manifest
    }
  }
  const index = 'docs/index.html';
  if (existsSync(join(root, index))) {
    const html = readFileSync(join(root, index), 'utf8');
    const found = [
      ...html.matchAll(/"softwareVersion":\s*"([^"]*)"/g),
      ...html.matchAll(/codegrowth (\d+\.\d+\.\d+) · MIT license/g),
    ];
    if (!found.length) problems.push(`${index} has no softwareVersion or footer version (run npm run demo)`);
    for (const [, v] of found) {
      if (v !== version) problems.push(`${index} has version ${v}, tag is ${version} (run npm run demo)`);
    }
  }
  const usage = 'docs/usage.md';
  if (existsSync(join(root, usage))) {
    const pins = [...readFileSync(join(root, usage), 'utf8').matchAll(/nolawi\/codegrowth@v(\d+\.\d+\.\d+)/g)];
    if (!pins.length) problems.push(`${usage} has no nolawi/codegrowth@vx.y.z pin`);
    for (const [, v] of pins) {
      if (v !== version) problems.push(`${usage} pins nolawi/codegrowth@v${v}, tag is ${version}`);
    }
  }
  return problems;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const tag = process.argv[2] || '';
  const version = tag.replace(/^v/, '');
  const problems = checkVersions(version);
  const notes = releaseNotes(readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8'), version);
  if (!notes) problems.push(`CHANGELOG.md has no "## [${version}]" section`);
  if (problems.length) {
    for (const p of problems) process.stderr.write(`release: ${p}\n`);
    process.exit(1);
  }
  process.stdout.write(`${notes}\n`);
}
