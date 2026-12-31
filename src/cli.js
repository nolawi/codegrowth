import { growthRates } from './rates.js';
import { writeFileSync, existsSync, readFileSync } from 'node:fs';
import { startSession, loadSession, saveSession, endSession, measureSession, sessionSummary, sessionLimit, sessionWarningsOff, trackingOff } from './session.js';
import { isGitRepo, hasCommits, isShallow } from './git.js';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, starterConfig, CONFIG_FILE, HISTORY_WINDOWS, insideRepo } from './config.js';
import { snapshot } from './snapshot.js';
import { writeReadme, readmeStatus } from './readme.js';
import { computeAlerts, formatAlerts } from './alerts.js';
import { pruneReport } from './prune.js';
import { diffCommits, diffMarkdown, dependencySummary } from './diff.js';
import { repoRoot } from './git.js';
import { relative } from 'node:path';
import { aiReport, aiHeadline, formatAi, recordSession } from './ai.js';
import { growthSinceRelease, sinceReleaseText } from './since-release.js';
import { fmtNum, fmtPct, pctChange, textTable, sparkText } from './format.js';

const HELP = `codegrowth - notice when your codebase grows too fast, and prune it

Usage: codegrowth <command> [options]

Commands:
  snapshot             Measure code size over git history
                         --by auto|ago|day|tag|week|month|commit
                                                    how to space points
                         --points <n>               how many points (default 8)
                         --since <window>           history window: 1w, 1mo, 3mo, 6mo, 1y, all
                         --rate week|month          show net lines per period
                         --json                     print JSON
  readme               Write the codegrowth block into README.md (between markers)
                         --file <path>              markdown file (default README.md)
                         --no-svg                   skip the chart images
                         --chart line|area          chart style (default line;
                                                    area stacks the categories)
                         --check                    exit 1 if the block is out of date
                         --decline                  don't write; stop offering the block
                                                    (sets readme.offer: false)
  check                Report growth alerts
                         --fail                     exit 1 when there are alerts
                         --json                     print JSON
  prune                Suggest what to cut: duplicates, unreferenced files, unused
                       dependencies, biggest recent additions (never deletes)
                         --limit <n>                items per section (1-100; default 10)
                         --json                     print JSON
  diff <base> [<head>] Line growth between two commits (default head: HEAD)
                         --markdown                 PR-comment markdown
                         --threshold <lines>        flag growth at or above this
                                                    many lines (minimum 1)
                         --fail                     exit 1 when over the threshold
                         --json                     print JSON
  ai                   How much of the recent growth came from Claude Code
                       sessions (opt-in: "ai": { "track": true }) and from
                       commits with a Co-Authored-By: Claude trailer
                         --days <n>                 window in days (default 7)
                         --json                     print JSON
  hook <event>         Claude Code hook entry point (session-start, stop, session-end);
                         reads the hook's JSON on stdin
  init                 Write a starter ${CONFIG_FILE}
                         --force                    overwrite the existing configuration
  config               Print the resolved configuration
  help                 Show this help
  version              Print the version

Common options:
  -C, --cwd <dir>      Run in <dir> instead of the current directory
  -c, --config <file>  Use this config file instead of ${CONFIG_FILE}
`;

function commandHelp(name) {
  const [overview, common] = HELP.split('\nCommon options:\n');
  const lines = overview.trimEnd().split('\n');
  const start = lines.findIndex((line) => /^ {2}(\S+)/.exec(line)?.[1] === name);
  if (start === -1) return HELP;
  const end = lines.findIndex((line, index) => index > start && /^ {2}\S/.test(line));
  const [usage] = lines[start].trim().match(/^\S+(?: (?:<[^>]+>|\[<[^>]+>\]))*/);
  const command = lines.slice(start, end === -1 ? lines.length : end).join('\n');
  return `Usage: codegrowth ${usage} [options]\n\n${command}\n\nCommon options:\n${common}`;
}

// Parses "--flag value", "--flag=value", "-f value" and boolean "--flag".
// `spec` maps option names (and short aliases) to "string" | "boolean" | "number".
export function parseArgs(argv, spec) {
  const opts = {};
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--') { positional.push(...argv.slice(i + 1)); break; }
    if (!arg.startsWith('-') || arg === '-') { positional.push(arg); continue; }
    let name = arg.replace(/^--?/, '');
    let value;
    const eq = name.indexOf('=');
    if (eq !== -1) { value = name.slice(eq + 1); name = name.slice(0, eq); }
    let negate = false;
    if (!(name in spec) && name.startsWith('no-') && spec[name.slice(3)] === 'boolean') {
      name = name.slice(3); negate = true;
    }
    const type = spec[name];
    if (!type) throw new Error(`unknown option ${arg}`);
    const key = spec.alias?.[name] ?? name;
    if (type === 'boolean') {
      opts[key] = negate ? false : value === undefined ? true : value !== 'false';
    } else {
      if (value === undefined) {
        value = argv[++i];
        if (value === undefined) throw new Error(`option ${arg} needs a value`);
      }
      if (type === 'number') {
        const n = Number(value);
        if (!Number.isFinite(n)) throw new Error(`option ${arg} needs a number`);
        value = n;
      }
      opts[key] = value;
    }
  }
  return { opts, positional };
}

export const COMMON = {
  cwd: 'string', C: 'string',
  config: 'string', c: 'string',
  help: 'boolean', h: 'boolean',
  alias: { C: 'cwd', c: 'config', h: 'help' },
};

export function version() {
  const pkg = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'package.json'), 'utf8'));
  return pkg.version;
}

function out(io, text) {
  io.stdout.write(text.endsWith('\n') ? text : text + '\n');
}

const SNAPSHOT_OPTS = { ...COMMON, by: 'string', points: 'number', since: 'string', json: 'boolean' };

export function takeSnapshot(argv, io, extra = {}) {
  const { opts, positional } = parseArgs(argv, { ...SNAPSHOT_OPTS, ...extra });
  const cwd = opts.cwd || io.cwd;
  const config = loadConfig(cwd, opts.config);
  if (opts.since !== undefined && !Object.hasOwn(HISTORY_WINDOWS, opts.since)) {
    throw new Error('--since must be one of 1w, 1mo, 3mo, 6mo, 1y, all');
  }
  if (opts.by && !['auto', 'ago', 'day', 'tag', 'week', 'month', 'commit'].includes(opts.by)) throw new Error('--by must be auto, ago, day, tag, week, month or commit');
  if (opts.points !== undefined && (!Number.isInteger(opts.points) || opts.points < 2 || opts.points > 52)) {
    throw new Error('--points must be a whole number from 2 to 52');
  }
  if (opts.limit !== undefined && (!Number.isInteger(opts.limit) || opts.limit < 1 || opts.limit > 100)) {
    throw new Error('--limit must be a whole number from 1 to 100');
  }
  // A short status line on interactive terminals, erased once the numbers are in.
  const tty = !opts.json && io.stderr && io.stderr.isTTY;
  let shown = false;
  const onProgress = tty ? (msg) => { io.stderr.write(msg); shown = true; } : undefined;
  try {
    const snap = snapshot(cwd, config, { by: opts.by, points: opts.points, window: opts.since, onProgress });
    return { snap, config, opts, positional, cwd };
  } finally {
    if (shown) io.stderr.write('\r\x1b[K');
  }
}

const SHALLOW_NOTE = 'codegrowth: this clone is shallow, so older history is cut off and the numbers start late. Run "git fetch --unshallow" for the full history.';

function warnShallow(snap, io) {
  if (snap.shallow && io.stderr) io.stderr.write(SHALLOW_NOTE + '\n');
}

export function snapshotTable(snap) {
  const rows = snap.points.map((p) => [
    p.label, fmtNum(p.totals.source), fmtNum(p.totals.tests), fmtNum(p.totals.docs),
    fmtNum(p.totals.config), fmtNum(p.totals.total), String(p.deps),
  ]);
  const first = snap.points[0];
  const last = snap.points[snap.points.length - 1];
  const since = snap.points.length > 1 ? `, ${fmtPct(pctChange(first.totals.total, last.totals.total))} since ${first.label}` : '';
  const spark = snap.points.length > 1 ? `${sparkText(snap.points.map((p) => p.totals.total))}  ` : '';
  const summary = `${spark}${fmtNum(last.totals.total)} lines in ${last.files} files${since} (by ${snap.by})`;
  const leaders = ['folders', 'files'].map((key) => {
    const items = snap.leaders?.[key] || [];
    return items.length ? '\nGrowing ' + key + ': ' + items.map((v) => v.path + ' (+' + fmtNum(v.delta) + ')').join(', ') : '';
  }).join('');
  const depDelta = snap.points.length > 1 ? last.deps - snap.points.at(-2).deps : 0;
  const depNote = depDelta ? '\nDependencies: ' + (depDelta > 0 ? '+' : '') + fmtNum(depDelta) + ' since ' + snap.points.at(-2).label : '';
  const prior = snap.points.at(-2)?.languages || {};
  const languages = Object.entries(last.languages || {}).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const mix = languages.map(([ext, lines]) => `${ext}: ${fmtNum(lines)} (${lines - (prior[ext] || 0) >= 0 ? '+' : ''}${fmtNum(lines - (prior[ext] || 0))})`);
  for (const [ext, lines] of Object.entries(prior)) {
    if (!(ext in (last.languages || {}))) mix.push(`${ext}: 0 (-${fmtNum(lines)})`);
  }
  return `${textTable(['point', 'source', 'tests', 'docs', 'config', 'total', 'deps'], rows)}\n\n${summary}`
    + leaders + depNote
    + (mix.length ? `\nSource by extension${snap.points.length > 1 ? ' (change since previous point)' : ''}: ${mix.join(', ')}` : '');
}

// `readme --decline`: remember "don't offer the README block" for this repo
// by setting readme.offer to false in .codegrowth.json (created if missing).
function declineReadme(argv, io) {
  const { opts } = parseArgs(argv, { ...COMMON, decline: 'boolean' });
  const cwd = opts.cwd || io.cwd;
  const path = opts.config || join(cwd, CONFIG_FILE);
  let user = {};
  if (existsSync(path)) {
    try {
      user = JSON.parse(readFileSync(path, 'utf8'));
    } catch (err) {
      throw new Error(`could not read ${path}: ${err.message}`);
    }
  }
  user.readme = { ...(user.readme || {}), offer: false };
  writeFileSync(path, JSON.stringify(user, null, 2) + '\n');
  out(io, `saved "readme": { "offer": false } in ${relative(cwd, path) || path}`);
  return 0;
}

function readStdin(io) {
  if (typeof io.stdinText === 'string') return io.stdinText;
  if (process.stdin.isTTY) return '';
  try { return readFileSync(0, 'utf8'); } catch { return ''; }
}

// Runs one Claude Code hook event. Hooks must never get in the user's way,
// so every failure is swallowed (set CODEGROWTH_DEBUG=1 to see it).
async function runHook(event, io) {
  let input = {};
  try { input = JSON.parse(readStdin(io) || '{}'); } catch { /* not JSON */ }
  const cwd = input.cwd || io.cwd;
  const sessionId = input.session_id || 'default';
  if (!isGitRepo(cwd)) return 0;
  const root = repoRoot(cwd);
  if (trackingOff(root)) return 0;
  const config = loadConfig(root);
  // Warnings and growth tracking are separate: either one keeps the hooks on.
  const warn = config.session.enabled !== false && !sessionWarningsOff();
  const track = config.ai.track === true;
  if (!warn && !track) return 0;
  if (event === 'session-start') {
    startSession(root, config, sessionId, io.stateDir);
    return 0; // SessionStart stdout becomes model context, so print nothing
  }
  const state = loadSession(sessionId, io.stateDir);
  if (!state) {
    if (event === 'stop') startSession(root, config, sessionId, io.stateDir); // plugin enabled mid-session
    return 0;
  }
  // session.minRepoLines: no warnings in repos that were smaller than that at session start.
  const tiny = config.session.minRepoLines > 0 && state.baseLines < config.session.minRepoLines;
  const limit = sessionLimit(config, state);
  const m = measureSession(state, config);
  if (track && (event === 'stop' || event === 'session-end')) recordSession(root, sessionId, state, m);
  if (event === 'stop') {
    if (tiny) return 0;
    const level = Math.floor(m.net / limit);
    if (warn && m.net > limit && level > (state.warnedLevel || 0)) {
      out(io, JSON.stringify({ systemMessage: `${sessionSummary(m, limit)} Consider /codegrowth:prune before adding more.` }));
      saveSession(sessionId, { ...state, warnedLevel: level }, io.stateDir);
    }
    return 0;
  }
  if (event === 'session-end') {
    if (warn && !tiny && m.net > limit) out(io, JSON.stringify({ systemMessage: sessionSummary(m, limit) }));
    endSession(sessionId, io.stateDir);
    return 0;
  }
  throw new Error(`unknown hook event "${event}" (use session-start, stop or session-end)`);
}

export function formatPrune(r) {
  const lines = ['Prune suggestions (codegrowth only suggests; nothing was changed)'];
  const section = (title, items, fmt) => {
    lines.push('', title);
    if (!items.length) lines.push('  none found');
    else for (const it of items) lines.push(`  ${fmt(it)}`);
  };
  if (r.since) section(`Biggest additions since ${r.since}`, r.biggestAdditions, (a) => `+${fmtNum(a.delta).padEnd(5)} ${a.path}${a.isNew ? ' (new)' : ''}`);
  section(`Duplicate files (${fmtNum(r.totals.duplicateFileLines)} redundant lines)`, r.duplicateFiles, (d) => `${String(d.lines).padStart(5)} lines  ${d.paths.join(' = ')}`);
  section('Duplicated blocks', r.duplicateBlocks, (b) => `${String(b.lines).padStart(5)} lines  ${b.occurrences.map((o) => `${o.path}:${o.start}-${o.end}`).join('  ~  ')}`);
  section('Files nothing seems to import (verify before removing)', r.unreferencedFiles, (f) => `${String(f.lines).padStart(5)} lines  ${f.path}`);
  section('Dependencies nothing seems to import', r.unusedDependencies, (d) => `${d.name}  (${d.manifest} ${d.field})`);
  lines.push('', 'Dedicated tools for a deeper pass');
  if (!r.tools.length) lines.push('  none for this stack');
  for (const t of r.tools) lines.push(`  ${t.name}: ${t.why}. ${t.installed ? `Run: ${t.command}` : `Not installed (${t.install})`}`);
  return lines.join('\n');
}

const commands = {
  async hook(argv, io) {
    const event = argv[0];
    if (!['session-start', 'stop', 'session-end'].includes(event)) {
      io.stderr.write(`codegrowth: unknown hook event "${event}" (use session-start, stop or session-end)\n`);
      return 2;
    }
    try {
      return await runHook(event, io);
    } catch (err) {
      if (process.env.CODEGROWTH_DEBUG) io.stderr.write(`codegrowth hook: ${err.stack || err}\n`);
      return 0;
    }
  },

  async snapshot(argv, io) {
    const { snap, opts, config, cwd } = takeSnapshot(argv, io, { rate: 'string' });
    if (opts.rate !== undefined && !['week', 'month'].includes(opts.rate)) throw new Error('--rate must be week or month');
    const rates = opts.rate ? growthRates(snap.points, opts.rate) : null;
    const root = repoRoot(cwd);
    const readme = readmeStatus(root, config);
    // Only with "ai": { "track": true }: the share of growth from Claude Code sessions.
    const ai = config.ai.track ? aiReport(root, config) : null;
    if (opts.json) {
      out(io, JSON.stringify({ ...snap, readme, ...(rates ? { rates } : {}), ...(ai ? { ai } : {}) }, null, 2));
      return 0;
    }
    out(io, snapshotTable(snap));
    if (rates?.length) {
      out(io, 'Net lines per ' + opts.rate + ': ' + rates.map((r) =>
        r.to + ' ' + (r.rate === null ? 'n/a' : (r.rate >= 0 ? '+' : '') + fmtNum(Math.round(r.rate)))
      ).join(', '));
    }
    if (ai) out(io, aiHeadline(ai));
    warnShallow(snap, io);
    const env = io.env || process.env;
    if (readme.block === 'missing' && readme.offer && io.stdout.isTTY && !env.GITHUB_ACTIONS && !env.CI) {
      out(io, `\nTip: run "codegrowth readme" to keep this chart in ${readme.file}.`);
    }
    return 0;
  },

  async readme(argv, io) {
    if (argv.includes('--decline')) return declineReadme(argv, io);
    const { snap, config, opts, cwd } = takeSnapshot(argv, io, { file: 'string', svg: 'boolean', chart: 'string', check: 'boolean' });
    if (opts.file !== undefined && !insideRepo(opts.file)) throw new Error('--file must be a relative path inside the repository');
    if (opts.chart !== undefined && !['line', 'area'].includes(opts.chart)) throw new Error('--chart must be line or area');
    const root = repoRoot(cwd);
    warnShallow(snap, io);
    const notes = config.readme.alerts ? computeAlerts(snap, config.alerts).slice(0, 1).map((a) => `⚠️ ${a.message}`) : [];
    const sinceRelease = config.compareTo === 'last-release' ? growthSinceRelease(root, config) : null;
    const res = writeReadme(root, snap, config, { file: opts.file, svg: opts.svg, chart: opts.chart, check: opts.check, notes, sinceRelease });
    const names = res.changed.map((f) => relative(root, f).split('\\').join('/'));
    if (opts.check) {
      if (names.length) { out(io, `out of date: ${names.join(', ')} (run: codegrowth readme)`); return 1; }
      out(io, 'up to date');
      return 0;
    }
    out(io, names.length ? `updated ${names.join(', ')}` : 'already up to date');
    return 0;
  },

  async ai(argv, io) {
    const { opts } = parseArgs(argv, { ...COMMON, days: 'number', json: 'boolean' });
    if (opts.days !== undefined && (!Number.isInteger(opts.days) || opts.days < 1 || opts.days > 365)) {
      throw new Error('--days must be a whole number from 1 to 365');
    }
    const cwd = opts.cwd || io.cwd;
    if (!isGitRepo(cwd)) throw new Error(`not a git repository: ${cwd}`);
    if (!hasCommits(cwd)) throw new Error('the repository has no commits yet');
    const config = loadConfig(cwd, opts.config);
    const root = repoRoot(cwd);
    const report = aiReport(root, config, { days: opts.days || config.ai.days });
    out(io, opts.json ? JSON.stringify(report, null, 2) : formatAi(report));
    if (!opts.json) warnShallow({ shallow: isShallow(root) }, io);
    return 0;
  },

  async check(argv, io) {
    const { snap, config, opts, cwd } = takeSnapshot(argv, io, { fail: 'boolean' });
    const alerts = computeAlerts(snap, config.alerts);
    const release = config.compareTo === 'last-release';
    const sinceRelease = release ? growthSinceRelease(repoRoot(cwd), config) : null;
    if (opts.json) {
      const json = { alerts: alerts.map(({ id, message, data }) => ({ id, message, data })) };
      if (release) json.sinceRelease = sinceRelease;
      out(io, JSON.stringify(json, null, 2));
    } else {
      if (release) out(io, sinceRelease ? `Code size: ${fmtNum(sinceRelease.after)} lines, ${sinceReleaseText(sinceRelease)}.` : 'compareTo is "last-release", but no release tags are reachable from HEAD yet.');
      out(io, formatAlerts(alerts));
    }
    return opts.fail && alerts.length ? 1 : 0;
  },

  async prune(argv, io) {
    const { snap, config, opts, cwd } = takeSnapshot(argv, io, { limit: 'number' });
    const report = pruneReport(repoRoot(cwd), config, { snapshot: snap, limit: opts.limit || 10 });
    out(io, opts.json ? JSON.stringify(report, null, 2) : formatPrune(report));
    return 0;
  },

  async diff(argv, io) {
    const { opts, positional } = parseArgs(argv, { ...COMMON, markdown: 'boolean', json: 'boolean', threshold: 'number', fail: 'boolean' });
    const cwd = opts.cwd || io.cwd;
    if (!positional[0]) throw new Error('usage: codegrowth diff <base> [<head>]');
    if (opts.threshold !== undefined && (!Number.isInteger(opts.threshold) || opts.threshold < 1)) {
      throw new Error('--threshold must be a whole number greater than 0');
    }
    const config = loadConfig(cwd, opts.config);
    const d = diffCommits(repoRoot(cwd), config, positional[0], positional[1] || 'HEAD');
    const over = Boolean(opts.threshold) && d.delta.total >= opts.threshold;
    const release = config.compareTo === 'last-release';
    const sinceRelease = release ? growthSinceRelease(repoRoot(cwd), config, positional[1] || 'HEAD') : null;
    if (opts.json) out(io, JSON.stringify({ ...d, threshold: opts.threshold ?? null, over, ...(release ? { sinceRelease } : {}) }, null, 2));
    else if (opts.markdown) out(io, diffMarkdown(d, { threshold: opts.threshold, sinceRelease }));
    else {
      const rows = ['source', 'tests', 'docs', 'config', 'total'].map((c) => [c, fmtNum(d.before[c]), fmtNum(d.after[c]), (d.delta[c] > 0 ? '+' : '') + fmtNum(d.delta[c])]);
      const depLine = dependencySummary(d);
      out(io, `${textTable(['', 'before', 'after', 'change'], rows)}\n\n+${fmtNum(d.added)} / -${fmtNum(d.removed)} lines in ${d.files.length} files${depLine ? `\n${depLine}` : ''}`);
    }
    return opts.fail && over ? 1 : 0;
  },

  async init(argv, io) {
    const { opts } = parseArgs(argv, { ...COMMON, force: 'boolean' });
    const cwd = opts.cwd || io.cwd;
    const path = join(cwd, CONFIG_FILE);
    if (existsSync(path) && !opts.force) {
      out(io, `${CONFIG_FILE} already exists (use --force to overwrite)`);
      return 1;
    }
    writeFileSync(path, JSON.stringify(starterConfig(), null, 2) + '\n');
    out(io, `wrote ${CONFIG_FILE}`);
    return 0;
  },

  async config(argv, io) {
    const { opts } = parseArgs(argv, COMMON);
    const cwd = opts.cwd || io.cwd;
    out(io, JSON.stringify(loadConfig(cwd, opts.config), null, 2));
    return 0;
  },

  async help([name], io) {
    out(io, name ? commandHelp(name) : HELP);
    return 0;
  },

  async version(_argv, io) {
    out(io, version());
    return 0;
  },
};

export function registerCommand(name, fn) {
  commands[name] = fn;
}

export async function main(argv, io = { stdout: process.stdout, stderr: process.stderr, cwd: process.cwd() }) {
  const [cmd = 'help', ...rest] = argv;
  if (cmd === '--help' || cmd === '-h') return commands.help([], io);
  if (cmd === 'help') return commands.help(rest, io);
  if (cmd === '--version' || cmd === '-v') return commands.version(rest, io);
  const fn = commands[cmd];
  if (!fn) {
    io.stderr.write(`codegrowth: unknown command "${cmd}"\n\n${HELP}`);
    return 2;
  }
  if (rest.includes('--help') || rest.includes('-h')) return commands.help([cmd], io);
  return fn(rest, io);
}
