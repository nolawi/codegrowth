// Growth since the last release tag, for "compareTo": "last-release": libraries
// that care about size per version see "+1.2k lines since v1.4.0" in `check`,
// the README headline and the PR comment instead of the change since the
// previous point.
import { spawnSync } from 'node:child_process';
import { tagsOnHead, parseSemver, compareSemver } from './git.js';
import { diffCommits, resolveCommit } from './diff.js';
import { fmtSigned, fmtPct, pctChange } from './format.js';

export const COMPARE_TO = ['previous', 'last-release'];

// The newest release tag reachable from `rev` (semver order when tags look
// like versions, otherwise commit time): { name, commit } or null.
export function lastRelease(root, rev = 'HEAD') {
  const head = resolveCommit(root, rev);
  // tagsOnHead lists tags merged into HEAD; for another rev, keep the ones that are its ancestors.
  let tags = rev === 'HEAD' ? tagsOnHead(root) : tagsOnHead(root).filter((t) => isAncestor(root, t.commit, head));
  // Version-looking tags are the releases; others (say, a moving "stable") are not.
  if (tags.some((t) => parseSemver(t.name))) {
    tags = tags.filter((t) => parseSemver(t.name)).sort((a, b) => compareSemver(parseSemver(a.name), parseSemver(b.name)) || a.time - b.time);
  }
  return tags.length ? { name: tags[tags.length - 1].name, commit: tags[tags.length - 1].commit } : null;
}

function isAncestor(root, a, b) {
  const r = spawnSync('git', ['merge-base', '--is-ancestor', a, b], { cwd: root, windowsHide: true });
  return r.status === 0;
}

// { tag, before, after, delta, pct } for the counted files, or null without tags.
export function growthSinceRelease(root, config, rev = 'HEAD') {
  const tag = lastRelease(root, rev);
  if (!tag) return null;
  const d = diffCommits(root, config, tag.commit, rev);
  return {
    tag: tag.name,
    commit: tag.commit,
    atHead: d.base === d.head,
    before: d.before.total,
    after: d.after.total,
    delta: d.delta.total,
    pct: pctChange(d.before.total, d.after.total),
  };
}

// "+1.2k lines (+8%) since v1.4.0".
export function sinceReleaseText(s) {
  return `${fmtSigned(s.delta)} lines (${fmtPct(s.pct)}) since ${s.tag}`;
}
