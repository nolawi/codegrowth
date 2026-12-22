#!/usr/bin/env node
// Before tagging a release: report lines a merge commit silently dropped.
// For each merge since <since-tag>, take the lines added on the merged side
// (merge-base..second parent) and check each still exists in that file at
// HEAD. Lines a later non-merge commit deleted on purpose are not reported.
// CHANGELOG.md and generated files are out of scope.
// Usage: node scripts/check-lost-lines.js <since-tag>
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SKIP = /^(CHANGELOG\.md|\.codegrowth\/|docs\/index\.html$)/;

function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

// Parse a unified diff into Map<path, Set<line>> for lines starting with sign.
export function diffLines(diff, sign) {
  const byFile = new Map();
  let path = null;
  for (const raw of diff.split('\n')) {
    if (raw.startsWith('+++ ') || raw.startsWith('--- ')) {
      const p = raw.slice(4).trim();
      if (raw.startsWith('+++ ')) path = p === '/dev/null' ? null : p.replace(/^b\//, '');
      else if (sign === '-') path = p === '/dev/null' ? null : p.replace(/^a\//, '');
      continue;
    }
    if (!path || !raw.startsWith(sign) || raw.startsWith(sign.repeat(3))) continue;
    const line = raw.slice(1);
    if (!line.trim() || SKIP.test(path)) continue;
    if (!byFile.has(path)) byFile.set(path, new Set());
    byFile.get(path).add(line);
  }
  return byFile;
}

export function findLostLines(cwd, since) {
  const merges = git(cwd, 'log', '--merges', '--format=%H', `${since}..HEAD`).split('\n').filter(Boolean);
  if (!merges.length) return [];

  const headCache = new Map();
  const headLines = (path) => {
    if (!headCache.has(path)) {
      let lines = new Set();
      try { lines = new Set(git(cwd, 'show', `HEAD:${path}`).split('\n')); } catch { /* deleted at HEAD */ }
      headCache.set(path, lines);
    }
    return headCache.get(path);
  };

  const lost = [];
  for (const merge of merges) {
    const parents = git(cwd, 'rev-list', '--parents', '-n', '1', merge).trim().split(' ').slice(1);
    if (parents.length < 2) continue;
    const base = git(cwd, 'merge-base', parents[0], parents[1]).trim();
    const added = diffLines(git(cwd, 'diff', '--unified=0', base, parents[1]), '+');
    // Lines a later non-merge commit deleted on purpose are not "lost".
    const removed = diffLines(git(cwd, 'log', '-p', '--no-merges', '--format=', `${merge}..HEAD`), '-');
    for (const [path, lines] of added) {
      for (const line of lines) {
        if (headLines(path).has(line)) continue;
        if (removed.get(path)?.has(line)) continue;
        lost.push({ path, line, merge });
      }
    }
  }
  return lost;
}

function main() {
  const since = process.argv[2];
  if (!since) { console.error('usage: check-lost-lines.js <since-tag>'); process.exit(2); }
  const lost = findLostLines(process.cwd(), since);
  for (const { path, line, merge } of lost) {
    console.log(`${path}: lost in merge ${merge.slice(0, 7)}: ${line}`);
  }
  if (lost.length) {
    console.error(`${lost.length} line(s) added on a merged branch are missing at HEAD. Restore them, or delete them in a normal commit if that was on purpose.`);
    process.exit(1);
  }
  console.log(`ok: no lines lost in merges since ${since}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
