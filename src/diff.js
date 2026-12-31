// Line growth between two commits, for PR comments and CI gates.
import { lsTree, readBlobs, git } from './git.js';
import { dirKey } from './snapshot.js';
import { classify, countLines, CATEGORIES } from './classify.js';
import { isManifest, listDeps, manifestEcosystem } from './deps.js';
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
    // Dependency names keyed by ecosystem, so a dependency moved from one
    // manifest to another in the same ecosystem is neither added nor removed.
    const depNames = new Map();
    for (const path of [...side.files.keys()].sort()) {
      const f = side.files.get(path);
      const n = cache.get(f.sha);
      if (n === null || n === undefined) continue;
      t[f.category] += n;
      if (texts.has(f.sha)) {
        const names = listDeps(path, texts.get(f.sha));
        deps += names.length;
        const ecosystem = manifestEcosystem(path);
        for (const name of names) {
          if (!depNames.has(`${ecosystem}:${name}`)) depNames.set(`${ecosystem}:${name}`, { ecosystem, name });
        }
      }
    }
    t.total = CATEGORIES.reduce((s, c) => s + t[c], 0);
    return { totals: t, deps, depNames };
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
  // Prefix names with their ecosystem only when the repo has several, so a
  // plain npm repo reads 'zod', not 'npm:zod'.
  const ecosystems = new Set([...A.depNames.values(), ...B.depNames.values()].map((d) => d.ecosystem));
  const display = ({ ecosystem, name }) => (ecosystems.size > 1 ? `${ecosystem}:${name}` : name);
  const depsAdded = [...B.depNames].filter(([key]) => !A.depNames.has(key)).map(([, d]) => display(d));
  const depsRemoved = [...A.depNames].filter(([key]) => !B.depNames.has(key)).map(([, d]) => display(d));
  return { base, head, before: A.totals, after: B.totals, delta, added, removed, depsBefore: A.deps, depsAfter: B.deps, depsAdded, depsRemoved, files };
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
  if (growingDirs.length) lines.push('', 'Biggest growing folders: ' + growingDirs.map(([p, n]) => p + ' ' + fmtSigned(n)).join(', '));
  const grown = d.files.filter((f) => f.delta > 0).slice(0, top);
  if (grown.length) {
    lines.push(...(growingDirs.length ? [] : ['']), 'Biggest additions: ' + grown.map((f) => `\`${f.path}\` ${fmtSigned(f.delta)}${f.isNew ? ' (new)' : ''}`).join(', '));
  }
  if (sinceRelease && !sinceRelease.atHead) {
    lines.push('', `Since ${sinceRelease.tag}, with this PR: ${fmtNum(sinceRelease.before)} → ${fmtNum(sinceRelease.after)} lines (${fmtSigned(sinceRelease.delta)}, ${fmtPct(sinceRelease.pct)}).`);
  }
  const depLine = dependencySummary(d, { markdown: true });
  if (depLine) lines.push('', depLine);
  const dDeps = d.depsAfter - d.depsBefore;
  if (dDeps) lines.push(...(growingDirs.length ? [] : ['']), `Dependencies: ${d.depsBefore} → ${d.depsAfter} (${fmtSigned(dDeps)}).`);
  if (over) lines.push('', 'Before merging, check for duplicated helpers, dead code and unused dependencies (`npx codegrowth prune`, or `/codegrowth:prune` in Claude Code).');
  return lines.join('\n');
}

// 'Dependencies: 41 → 47. Added: `zod`, `date-fns`. Removed: `moment`.'
// At most 8 names per list, then 'and N more', so the comment stays short.
// Empty when no dependency was added or removed.
export function dependencySummary(d, { markdown = false } = {}) {
  const added = d.depsAdded || [];
  const removed = d.depsRemoved || [];
  if (!added.length && !removed.length) return '';
  const fmt = (name) => (markdown ? `\`${name}\`` : name);
  const list = (names) => {
    const shown = names.slice(0, 8).map(fmt).join(', ');
    return names.length > 8 ? `${shown} and ${names.length - 8} more` : shown;
  };
  let line = `Dependencies: ${d.depsBefore} → ${d.depsAfter}.`;
  if (added.length) line += ` Added: ${list(added)}.`;
  if (removed.length) line += ` Removed: ${list(removed)}.`;
  return line;
}
