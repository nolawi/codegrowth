import { CATEGORIES } from './classify.js';
import { readFileSync, existsSync, realpathSync, lstatSync, readlinkSync } from 'node:fs';
import { join, dirname, basename, resolve, relative, sep, isAbsolute, posix, win32 } from 'node:path';

export function insideRepo(p) {
  if (typeof p !== 'string' || !p.trim()) return false;
  if (posix.isAbsolute(p) || win32.isAbsolute(p) || /^[A-Za-z]:/.test(p)) return false;
  const norm = posix.normalize(p.replaceAll('\\', '/'));
  return norm !== '..' && !norm.startsWith('../');
}

export function assertInsideRepoReal(root, targetPath, label) {
  const realRoot = realpathSync(root);
  let probe = resolve(root, targetPath);
  const tail = [];
  for (let depth = 0; depth < 40; depth++) {
    try {
      const realProbe = realpathSync(probe);
      const resolved = resolve(realProbe, ...tail);
      const rel = relative(realRoot, resolved);
      if (rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) {
        throw new Error(`${label} must stay inside the repository (resolves outside)`);
      }
      return;
    } catch (err) {
      if (err.message?.includes('must stay inside the repository')) throw err;
      try {
        if (lstatSync(probe).isSymbolicLink()) {
          probe = resolve(dirname(probe), readlinkSync(probe));
          continue;
        }
      } catch { /* probe does not exist yet */ }
      const parent = dirname(probe);
      if (parent === probe) break;
      tail.unshift(basename(probe));
      probe = parent;
    }
  }
}

export const BY_VALUES = ['auto', 'ago', 'day', 'tag', 'week', 'month', 'commit'];
export const CHART_VALUES = ['line', 'area'];
export const COMPARE_VALUES = ['previous', 'last-release'];

export const CONFIG_FILE = '.codegrowth.json';
export const HISTORY_WINDOWS = Object.freeze({
  '1w': { days: 7, label: 'week' },
  '1mo': { days: 30, label: 'month' },
  '3mo': { days: 91, label: '3 months' },
  '6mo': { days: 182, label: '6 months' },
  '1y': { days: 365, label: 'year' },
  all: { days: Infinity },
});

export const ALERT_IDS = ['growth-spike', 'above-baseline', 'tests-outpace-source', 'concentrated-growth', 'deps-jump', 'unusual-growth'];

export const DEFAULT_CONFIG = Object.freeze({
  // How many points to sample from history, and how to space them:
  // "auto" (tags if there are enough, else weeks, months, or evenly spaced commits
  // for young repos), "tag", "week", "month", "commit".
  points: 8,
  by: 'auto',
  window: 'all',
  // What the README headline, `check` and the PR comment compare with:
  // "previous" (the first point of the window) or "last-release" (the newest
  // release tag, e.g. "+1.2k lines since v1.4.0").
  compareTo: 'previous',
  // Extra paths to skip, gitignore-style globs. Vendored, generated and lock
  // files are already skipped by default.
  ignore: [],
  gitattributes: true,
  // Extra globs that force a file into a category. Checked before the built-in rules.
  categories: { source: [], tests: [], docs: [], config: [] },
  // Files bigger than this are treated as data dumps and skipped.
  maxFileBytes: 1_000_000,
  readme: {
    file: 'README.md',
    sparkline: true,
    // Chart style: "line" (one line per category) or "area" (stacked bands
    // whose top edge is the total).
    chart: 'line',
    svgDir: '.codegrowth',
    rows: 5,
    leaders: false,
    // Show the most important growth alert as a note under the summary.
    alerts: true,
    // Offer to add the block (skill question, CLI tip) when the README has none.
    offer: true,
  },
  alerts: {
    // Lines grew more than this % in the latest interval.
    maxGrowthPct: 25,
    // Latest interval grew more than this many times the typical interval.
    baselineFactor: 2,
    // Tests grew this many times faster than source over the window.
    testsVsSourceFactor: 1.5,
    // One directory accounts for at least this % of the latest growth.
    concentrationPct: 60,
    // Ignore changes smaller than this many lines...
    minLines: 200,
    // ...or smaller than this % of the codebase.
    minPct: 5,
    // More than this many new dependencies in the latest interval.
    maxNewDeps: 5,
    // Mark any point that grew (or shrank) more than this many times the
    // repo's median pace, on the chart and in `check` (0 = off).
    unusualFactor: 3,
    // Alert ids to turn off, e.g. ["tests-outpace-source"].
    disable: [],
  },
  session: {
    // Set to false to turn the Claude Code session hook off for this repo.
    enabled: true,
    // Warn at the end of a Claude Code session that added more than this many lines.
    maxLines: 500,
    // Also warn past this % of the codebase, when that is lower (0 = off).
    maxPct: 0,
    // Stay quiet in repos with fewer counted lines than this at session start (0 = off).
    minRepoLines: 0,
  },
  ai: {
    // Opt-in: record how many lines each Claude Code session adds (kept in
    // .git/codegrowth/, never committed) and report the share of growth.
    track: false,
    // The window `codegrowth ai` and the snapshot line look back over.
    days: 7,
  },
});

export function loadConfig(cwd, explicitPath) {
  const path = explicitPath || join(cwd, CONFIG_FILE);
  let user = {};
  if (existsSync(path)) {
    let text;
    try {
      text = readFileSync(path, 'utf8');
      user = JSON.parse(text);
    } catch (err) {
      throw new Error(`could not read ${path}: ${err.message}`);
    }
  } else if (explicitPath) {
    throw new Error(`config file not found: ${explicitPath}`);
  }
  const config = merge(DEFAULT_CONFIG, user);
  validate(config);
  return config;
}

function isObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

export function merge(base, over) {
  if (!isObject(over)) return structuredClone(base);
  const out = structuredClone(base);
  for (const [k, v] of Object.entries(over)) {
    if (k.startsWith('$')) continue; // allow "$schema" and comments like "$comment"
    if (isObject(v) && isObject(out[k])) out[k] = merge(out[k], v);
    else out[k] = v;
  }
  return out;
}

function editDistance(a, b) {
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = i - 1;
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const next = dp[j];
      dp[j] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, dp[j], dp[j - 1]);
      prev = next;
    }
  }
  return dp[b.length];
}

function suggestKey(key, validKeys) {
  let best = null;
  let bestDist = Infinity;
  for (const candidate of validKeys) {
    const dist = editDistance(key.toLowerCase(), candidate.toLowerCase());
    if (dist < bestDist) {
      bestDist = dist;
      best = candidate;
    }
  }
  return best && bestDist <= Math.max(2, Math.floor(best.length / 2)) ? best : null;
}

function validate(c) {
  const problems = [];
  const validTopKeys = Object.keys(DEFAULT_CONFIG);
  for (const k of Object.keys(c)) {
    if (k.startsWith('$')) continue;
    if (!Object.hasOwn(DEFAULT_CONFIG, k)) {
      const hint = suggestKey(k, validTopKeys);
      problems.push(hint ? `unknown option "${k}" (did you mean "${hint}"?)` : `unknown option "${k}"`);
    }
  }
  if (!Number.isInteger(c.points) || c.points < 2 || c.points > 52) problems.push('"points" must be an integer from 2 to 52');
  if (!BY_VALUES.includes(c.by)) problems.push('"by" must be one of ' + BY_VALUES.join(', '));
  if (typeof c.window !== 'string' || !Object.hasOwn(HISTORY_WINDOWS, c.window)) problems.push('"window" must be one of ' + Object.keys(HISTORY_WINDOWS).join(', '));
  if (!COMPARE_VALUES.includes(c.compareTo)) problems.push('"compareTo" must be ' + COMPARE_VALUES.map((v) => JSON.stringify(v)).join(' or '));
  if (typeof c.gitattributes !== 'boolean') problems.push('"gitattributes" must be true or false');
  if (!Array.isArray(c.ignore)) problems.push('"ignore" must be an array of globs');
  else if (c.ignore.some((entry) => typeof entry !== 'string')) problems.push('"ignore" entries must be strings');
  if (typeof c.maxFileBytes !== 'number' || !Number.isFinite(c.maxFileBytes) || c.maxFileBytes <= 0) problems.push('"maxFileBytes" must be a positive number');
  for (const [k, v] of Object.entries(c.categories || {})) {
    if (!CATEGORIES.includes(k)) problems.push(`unknown category "${k}" (use ${CATEGORIES.join(', ')})`);
    else if (!Array.isArray(v)) problems.push(`"categories.${k}" must be an array of globs`);
    else if (v.some((entry) => typeof entry !== 'string')) problems.push(`"categories.${k}" entries must be strings`);
  }
  for (const [k, v] of Object.entries(c.alerts || {})) {
    if (k === 'disable') {
      if (!Array.isArray(v)) problems.push('"alerts.disable" must be an array of alert ids');
      else for (const id of v) if (!ALERT_IDS.includes(id)) problems.push(`unknown alert "${id}" in "alerts.disable" (use ${ALERT_IDS.join(', ')})`);
    } else if (typeof v !== 'number' || v < 0) problems.push(`"alerts.${k}" must be a non-negative number`);
  }
  if (!insideRepo(c.readme?.file)) problems.push('"readme.file" must be a relative path inside the repository');
  if (!insideRepo(c.readme?.svgDir)) problems.push('"readme.svgDir" must be a relative path inside the repository');
  if (typeof c.readme?.sparkline !== 'boolean') problems.push('"readme.sparkline" must be true or false');
  if (!CHART_VALUES.includes(c.readme?.chart)) problems.push('"readme.chart" must be ' + CHART_VALUES.map((v) => JSON.stringify(v)).join(' or '));
  if (typeof c.readme?.leaders !== 'boolean') problems.push('"readme.leaders" must be true or false');
  if (!Number.isInteger(c.readme?.rows) || c.readme.rows < 1) problems.push('"readme.rows" must be a whole number of 1 or more');
  if (typeof c.readme?.alerts !== 'boolean') problems.push('"readme.alerts" must be true or false');
  if (typeof c.readme?.offer !== 'boolean') problems.push('"readme.offer" must be true or false');
  if (typeof c.session?.enabled !== 'boolean') problems.push('"session.enabled" must be true or false');
  if (!Number.isInteger(c.session?.maxLines) || c.session.maxLines < 1) problems.push('"session.maxLines" must be a whole number of 1 or more');
  if (c.session && (typeof c.session.maxPct !== 'number' || c.session.maxPct < 0 || c.session.maxPct > 100)) problems.push('"session.maxPct" must be a number from 0 to 100');
  if (c.session && (!Number.isInteger(c.session.minRepoLines) || c.session.minRepoLines < 0)) problems.push('"session.minRepoLines" must be a whole number of 0 or more');
  if (typeof c.ai?.track !== 'boolean') problems.push('"ai.track" must be true or false');
  if (!Number.isInteger(c.ai?.days) || c.ai.days < 1 || c.ai.days > 365) problems.push('"ai.days" must be a whole number from 1 to 365');
  if (problems.length) throw new Error(`invalid ${CONFIG_FILE}:\n  - ${problems.join('\n  - ')}`);
}

export function starterConfig() {
  const { points, by, compareTo, ignore, categories, readme, alerts, session, ai } = DEFAULT_CONFIG;
  return {
    $schema: 'https://raw.githubusercontent.com/nolawi/codegrowth/main/schema/codegrowth.schema.json',
    points, by, compareTo, ignore, categories, readme, alerts, session, ai,
  };
}
