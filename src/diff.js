// Line growth between two commits, for PR comments and CI gates.
import { lsTree, readBlobs, git } from './git.js';
import { dirKey } from './snapshot.js';
import { classify, countLines, CATEGORIES } from './classify.js';
import { isManifest, countDeps } from './deps.js';
import { fmtNum, fmtSigned, fmtPct, pctChange } from './format.js';
import { attributeFor, treeAttributes } from './gitattributes.js';

function measureTree(entries, rules, config, cache, manifests) {
  const files = new Map();
  const need = [];
  for (const e of entries) {
    const category = classify(e.path, config, attributeFor(e.path, rules));
    if (!category || e.size > config.maxFileBytes) continue;
    files.set(e.path, { sha: e.sha, category });
    if (!cache.has(e.sha)) need.push(e.sha);
    if (isManifest(e.path)) manifests.add(e.sha);
  }
  return { files, need };
}

export function resolveCommit(root, rev) {
  return git(['rev-parse', '--verify', `${rev}^{commit}`], root).trim();
}

export function diffCommits(root, config, baseRev, headRev = 'HEAD') {
  const base = resolveCommit(root, baseRev);
  const head = resolveCommit(root, headRev);
  const cache = new Map();
  const texts = new Map();
  const manifests = new Set();
  const trees = [lsTree(root, base), lsTree(root, head)];
  const rules = treeAttributes(root, trees, config);
  const [a, b] = trees.map((entries, i) => measureTree(entries, rules[i], config, cache, manifests));
  readBlobs(root, [...new Set([...a.need, ...b.need])], (sha, buf) => {
    cache.set(sha, countLines(buf));
    if (manifests.has(sha)) texts.set(sha, buf.toString('utf8'));
  });

  const total = (side) => {
    const t = Object.fromEntries(CATEGORIES.map((c) => [c, 0]));
    let deps = 0;
    for (const [path, f] of side.files) {
      const n = cache.get(f.sha);
      if (n === null || n === undefined) continue;
      t[f.category] += n;
      if (texts.has(f.sha)) deps += countDeps(path, texts.get(f.sha));
    }
    t.total = CATEGORIES.reduce((s, c) => s + t[c], 0);
    return { totals: t, deps };
  };

  const files = [];
  for (const path of new Set([...a.files.keys(), ...b.files.keys()])) {
    const fa = a.files.get(path);
    const fb = b.files.get(path);
    if (fa && fb && fa.sha === fb.sha) continue;
    const before = fa ? cache.get(fa.sha) ?? 0 : 0;
    const after = fb ? cache.get(fb.sha) ?? 0 : 0;
    if (before === after) continue;
    files.push({ path, category: (fb || fa).category, before, after, delta: after - before, isNew: !fa, removed: !fb });
  }
  files.sort((x, y) => y.delta - x.delta || x.path.localeCompare(y.path));

  const A = total(a);
  const B = total(b);
  const delta = Object.fromEntries([...CATEGORIES, 'total'].map((c) => [c, B.totals[c] - A.totals[c]]));
  const added = files.filter((f) => f.delta > 0).reduce((s, f) => s + f.delta, 0);
  const removed = -files.filter((f) => f.delta < 0).reduce((s, f) => s + f.delta, 0);
  return { base, head, before: A.totals, after: B.totals, delta, added, removed, depsBefore: A.deps, depsAfter: B.deps, files };
}

export const PR_MARKER = '<!-- codegrowth:pr -->';

export function diffMarkdown(d, { threshold = 0, top = 5, sinceRelease = null } = {}) {
  const over = threshold && d.delta.total >= threshold;
  const head = over
    ? `**codegrowth:** this PR grows the code by **${fmtSigned(d.delta.total)} lines** (${fmtPct(pctChange(d.before.total, d.after.total))}), over the ${fmtNum(threshold)}-line threshold.`
    : `**codegrowth:** this PR changes the code by ${fmtSigned(d.delta.total)} lines (${fmtPct(pctChange(d.before.total, d.after.total))}).`;
  const lines = [PR_MARKER, head, '', '| | Source | Tests | Docs | Config | Total |', '|:--|--:|--:|--:|--:|--:|'];
  const row = (label, t) => `| ${label} | ${CATEGORIES.map((c) => fmtNum(t[c])).join(' | ')} | ${fmtNum(t.total)} |`;
  lines.push(row('Before', d.before), row('After', d.after));
  lines.push(`| Change | ${CATEGORIES.map((c) => fmtSigned(d.delta[c])).join(' | ')} | ${fmtSigned(d.delta.total)} |`);
  const dirs = new Map();
  for (const f of d.files) dirs.set(dirKey(f.path), (dirs.get(dirKey(f.path)) || 0) + f.delta);
  const growingDirs = [...dirs].filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, top);
  const grown = d.files.filter((f) => f.delta > 0).slice(0, top);
  // One paragraph, so the comment stays short.
  const growth = [];
  if (growingDirs.length) growth.push('Biggest growing folders: ' + growingDirs.map(([p, n]) => `\`${p}\` ${fmtSigned(n)}`).join(', '));
  if (grown.length) growth.push('Biggest additions: ' + grown.map((f) => `\`${f.path}\` ${fmtSigned(f.delta)}${f.isNew ? ' (new)' : ''}`).join(', '));
  if (growth.length) lines.push('', growth.join('. '));
  if (sinceRelease && !sinceRelease.atHead) {
    lines.push('', `Since ${sinceRelease.tag}, with this PR: ${fmtNum(sinceRelease.before)} → ${fmtNum(sinceRelease.after)} lines (${fmtSigned(sinceRelease.delta)}, ${fmtPct(sinceRelease.pct)}).`);
  }
  const dDeps = d.depsAfter - d.depsBefore;
  if (dDeps) lines.push('', `Dependencies: ${d.depsBefore} → ${d.depsAfter} (${fmtSigned(dDeps)}).`);
  if (over) lines.push('', 'Before merging, check for duplicated helpers, dead code and unused dependencies (`npx codegrowth prune`, or `/codegrowth:prune` in Claude Code).');
  return lines.join('\n');
}
