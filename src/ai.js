// Growth from AI coding: how much of the repo's recent growth came from
// Claude Code sessions (measured by the session hooks, opt-in with
// "ai": { "track": true }) and from commits with a Co-Authored-By: Claude
// trailer (a rough signal read from git history).
//
// Session totals are kept in the repo's git directory (.git/codegrowth/), so
// they are never committed and the CLI can read them outside Claude Code.

import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { git, firstParentLog, readBlobs, lsTree } from './git.js';
import { attributeFor, treeAttributes } from './gitattributes.js';
import { classify, countLines, CATEGORIES } from './classify.js';
import { diffCommits } from './diff.js';
import { fmtSigned } from './format.js';

const DAY = 86400;
// Sessions older than this are dropped from the history file.
export const KEEP_DAYS = 90;
const MAX_SESSIONS = 2000;
const TRAILER = /^co-authored-by:\s*.*\bclaude\b/im;

export function historyPath(root) {
  const dir = git(['rev-parse', '--git-common-dir'], root).trim();
  return join(resolve(root, dir), 'codegrowth', 'sessions.json');
}

export function loadHistory(root) {
  try {
    const data = JSON.parse(readFileSync(historyPath(root), 'utf8'));
    return Array.isArray(data.sessions) ? data.sessions : [];
  } catch {
    return [];
  }
}

// Session ids are hashed: the history only needs to tell sessions apart.
const sessionKey = (id) => createHash('sha256').update(String(id)).digest('hex').slice(0, 16);

// Adds or updates one session's totals. Called on every Stop, so a session
// that never reaches SessionEnd (a crash, a closed terminal) still counts.
export function recordSession(root, sessionId, state, m, now = Date.now()) {
  const key = sessionKey(sessionId);
  const cutoff = now - KEEP_DAYS * DAY * 1000;
  const sessions = loadHistory(root).filter((s) => s.id !== key && Date.parse(s.end) >= cutoff);
  sessions.push({
    id: key,
    start: state.startedAt,
    end: new Date(now).toISOString(),
    net: m.net,
    added: m.added,
    removed: m.removed,
    byCategory: m.byCategory,
  });
  sessions.sort((a, b) => Date.parse(a.end) - Date.parse(b.end));
  const path = historyPath(root);
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify({ version: 1, sessions: sessions.slice(-MAX_SESSIONS) }) + '\n');
  renameSync(tmp, path);
}

// Commits since `since` (unix seconds) reachable from HEAD, with their line
// changes in counted files, measured the way snapshot counts lines (generated,
// binary and oversized files skipped): [{ commit, time, claude, added, removed }].
export function recentCommits(root, config, since) {
  const r = spawnSync('git', [
    'log', `--since=@${since}`, '--no-merges', '--no-renames', '-z', '--raw', '--no-abbrev',
    '--format=%x01%H%x02%ct%x02%B%x03',
  ], { cwd: root, maxBuffer: 1 << 30, windowsHide: true });
  if (r.status !== 0) return [];
  // Apply attributes at HEAD consistently to every historical commit.
  const rules = treeAttributes(root, [lsTree(root, 'HEAD')], config)[0];
  const commits = [];
  const want = new Set();
  for (const rec of r.stdout.toString('utf8').split('\x01').slice(1)) {
    const end = rec.indexOf('\x03');
    const [commit, time, body] = rec.slice(0, end).split('\x02');
    const files = [];
    // Raw entries: ":oldmode newmode oldsha newsha status\0path\0".
    const parts = rec.slice(end + 1).split('\0');
    for (let i = 0; i < parts.length - 1; i++) {
      const m = /^\s*:(\d+) (\d+) ([0-9a-f]+) ([0-9a-f]+) \S+$/.exec(parts[i]);
      if (!m) continue;
      const path = parts[++i];
      if (!classify(path, config, attributeFor(path, rules))) continue;
      const blob = (mode, sha) => (/^0+$/.test(sha) || !mode.startsWith('100') ? null : sha);
      const before = blob(m[1], m[3]);
      const after = blob(m[2], m[4]);
      for (const sha of [before, after]) if (sha) want.add(sha);
      files.push([before, after]);
    }
    commits.push({ commit, time: Number(time), claude: TRAILER.test(body), files });
  }
  const lines = new Map();
  readBlobs(root, [...want], (sha, buf) => lines.set(sha, buf.length > config.maxFileBytes ? null : countLines(buf)));
  return commits.map(({ files, ...c }) => {
    let added = 0;
    let removed = 0;
    for (const [before, after] of files) {
      const a = before ? lines.get(before) : 0;
      const b = after ? lines.get(after) : 0;
      if (a === null || b === null || a === undefined || b === undefined) continue;
      if (b > a) added += b - a; else removed += a - b;
    }
    return { ...c, added, removed };
  });
}

// Net growth of the counted files over the window: HEAD against the last
// first-parent commit before it starts (or nothing, for a younger repo).
function windowGrowth(root, config, since) {
  const log = firstParentLog(root);
  const base = log.find((e) => e.time < since);
  const head = log[0].commit;
  if (!base) return diffCommits(root, config, head, head).after.total;
  return diffCommits(root, config, base.commit, head).delta.total;
}

// The report behind `codegrowth ai` and the snapshot line.
export function aiReport(root, config, { days = config.ai.days, now = Math.floor(Date.now() / 1000) } = {}) {
  const since = now - days * DAY;
  const growth = windowGrowth(root, config, since);

  const sessions = loadHistory(root).filter((s) => Date.parse(s.end) / 1000 >= since);
  const byCategory = Object.fromEntries(CATEGORIES.map((c) => [c, 0]));
  for (const s of sessions) for (const c of CATEGORIES) byCategory[c] += s.byCategory?.[c] || 0;
  const sessionNet = sessions.reduce((sum, s) => sum + s.net, 0);

  const commits = recentCommits(root, config, since);
  const claude = commits.filter((c) => c.claude);
  const trailerNet = claude.reduce((sum, c) => sum + c.added - c.removed, 0);

  const share = (n) => (growth > 0 && n > 0 ? Math.round((n / growth) * 100) : null);
  return {
    days,
    since: new Date(since * 1000).toISOString(),
    tracking: Boolean(config.ai.track),
    growth,
    sessions: { count: sessions.length, net: sessionNet, byCategory, pctOfGrowth: share(sessionNet) },
    trailers: { commits: claude.length, of: commits.length, net: trailerNet, pctOfGrowth: share(trailerNet) },
  };
}

const period = (days) => (days === 7 ? 'this week' : days === 1 ? 'today' : `in the last ${days} days`);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// One line, e.g. "Claude Code sessions added +2.1k lines this week, 60% of the +3.5k net growth."
export function aiHeadline(r) {
  const when = period(r.days);
  if (!r.tracking) return null;
  if (!r.sessions.count) return `No Claude Code sessions recorded ${when}.`;
  let s = `Claude Code sessions added ${fmtSigned(r.sessions.net)} lines ${when}`;
  if (r.sessions.pctOfGrowth !== null) s += `, ${r.sessions.pctOfGrowth}% of the ${fmtSigned(r.growth)} net growth`;
  return `${s} (${plural(r.sessions.count, 'session')}).`;
}

export function formatAi(r) {
  const when = period(r.days);
  const lines = [`Code growth ${when}: ${fmtSigned(r.growth)} lines (HEAD vs ${r.since.slice(0, 10)})`, ''];
  if (r.tracking) {
    lines.push(aiHeadline(r));
    if (r.sessions.count) {
      const parts = CATEGORIES.filter((c) => r.sessions.byCategory[c]).map((c) => `${c} ${fmtSigned(r.sessions.byCategory[c])}`);
      if (parts.length) lines.push(`  by category: ${parts.join(', ')}`);
    }
  } else {
    lines.push('Claude Code sessions: not tracked. Set "ai": { "track": true } in .codegrowth.json to record each session\'s growth.');
  }
  const t = r.trailers;
  let tl = `Commits with a Co-Authored-By: Claude trailer: ${t.commits} of ${t.of}`;
  if (t.commits) {
    tl += `, ${fmtSigned(t.net)} lines`;
    if (t.pctOfGrowth !== null) tl += ` (${t.pctOfGrowth}% of growth)`;
  }
  lines.push(tl + '.');
  lines.push('', 'Session lines include work that is not committed yet, and growth can be cut back later, so the shares are a rough guide and can add up to more than 100%.');
  return lines.join('\n');
}
