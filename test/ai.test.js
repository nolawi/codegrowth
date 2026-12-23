import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FixtureRepo, lines, T0, DAY } from './fixture.js';
import { main } from '../src/cli.js';
import { loadConfig } from '../src/config.js';
import { aiReport, recentCommits, recordSession, loadHistory, historyPath, aiHeadline, formatAi } from '../src/ai.js';
import { run } from './helpers.js';

const CLAUDE = 'feat: add b\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>';

async function hook(event, repo, stateDir, sessionId = 's1') {
  let stdout = '';
  const io = {
    cwd: repo.dir,
    stateDir,
    stdinText: JSON.stringify({ session_id: sessionId, cwd: repo.dir }),
    stdout: { write: (s) => { stdout += s; } },
    stderr: { write: () => {} },
  };
  return { code: await main(['hook', event], io), stdout };
}

function repoWithHistory() {
  const r = new FixtureRepo();
  r.commit(T0, { 'src/a.ts': lines(100) });
  r.commit(T0 + 10 * DAY, { 'src/b.ts': lines(300), 'package-lock.json': lines(9000) }, CLAUDE);
  r.commit(T0 + 11 * DAY, { 'src/a.ts': lines(80), 'src/c.ts': lines(120) }, 'human change');
  r.commit(T0 + 12 * DAY, { 'src/b.ts': lines(250), 'gen.ts': '// @generated\n' + lines(500) }, 'trim b\n\nco-authored-by: claude <noreply@anthropic.com>');
  return r;
}

test('commits with a Claude co-author trailer are counted like snapshot counts lines', () => {
  const r = repoWithHistory();
  try {
    const config = loadConfig(r.dir);
    const commits = recentCommits(r.dir, config, T0 + 5 * DAY);
    assert.equal(commits.length, 3);
    const claude = commits.filter((c) => c.claude);
    assert.equal(claude.length, 2, 'trailer match ignores case');
    // +300 (lock file skipped), then -50 (generated file skipped).
    assert.deepEqual(claude.map((c) => [c.added, c.removed]).sort(), [[0, 50], [300, 0]]);
    const human = commits.find((c) => !c.claude);
    assert.deepEqual([human.added, human.removed], [120, 20]);
  } finally { r.cleanup(); }
});

test('aiReport compares trailer and session growth with the window growth', () => {
  const r = repoWithHistory();
  try {
    const config = loadConfig(r.dir);
    const rep = aiReport(r.dir, config, { days: 7, now: T0 + 14 * DAY });
    // Window starts at T0 + 7 days: base is the first commit (100 lines), HEAD has 80 + 250 + 120.
    assert.equal(rep.growth, 350);
    assert.equal(rep.tracking, false);
    assert.deepEqual(rep.trailers, { commits: 2, of: 3, net: 250, pctOfGrowth: 71 });
    assert.equal(aiHeadline(rep), null, 'no session line unless tracking is on');
    assert.match(formatAi(rep), /not tracked\. Set "ai": \{ "track": true \}/);
    assert.match(formatAi(rep), /Co-Authored-By: Claude trailer: 2 of 3, \+250 lines \(71% of growth\)/);

    // A window longer than the repo's history measures everything from nothing.
    assert.equal(aiReport(r.dir, config, { days: 365, now: T0 + 14 * DAY }).growth, 450);
  } finally { r.cleanup(); }
});

test('session history is kept in the git dir, updated per session and pruned', () => {
  const r = repoWithHistory();
  try {
    const m = { net: 40, added: 50, removed: 10, byCategory: { source: 30, tests: 10, docs: 0, config: 0 } };
    const now = (T0 + 13 * DAY) * 1000;
    recordSession(r.dir, 'old', { startedAt: new Date(now - 200 * DAY * 1000).toISOString() }, m, now - 100 * DAY * 1000);
    recordSession(r.dir, 'abc', { startedAt: new Date(now).toISOString() }, m, now);
    recordSession(r.dir, 'abc', { startedAt: new Date(now).toISOString() }, { ...m, net: 90 }, now + 1000);
    const h = loadHistory(r.dir);
    assert.equal(h.length, 1, 'same session is updated in place; 100-day-old session dropped');
    assert.equal(h[0].net, 90);
    assert.notEqual(h[0].id, 'abc', 'session ids are hashed');
    assert.ok(historyPath(r.dir).startsWith(join(r.dir, '.git')), historyPath(r.dir));
    assert.equal(r.git('status', '--porcelain'), '', 'nothing shows up in the working tree');

    const config = { ...loadConfig(r.dir), ai: { track: true, days: 7 } };
    const rep = aiReport(r.dir, config, { days: 7, now: T0 + 14 * DAY });
    assert.deepEqual(rep.sessions, { count: 1, net: 90, byCategory: m.byCategory, pctOfGrowth: 26 });
    assert.equal(aiHeadline(rep), 'Claude Code sessions added +90 lines this week, 26% of the +350 net growth (1 session).');
  } finally { r.cleanup(); }
});

test('hooks record sessions only when ai.track is on, even with warnings off', async () => {
  const r = new FixtureRepo();
  const state = mkdtempSync(join(tmpdir(), 'codegrowth-state-'));
  try {
    r.commit(T0, { '.codegrowth.json': JSON.stringify({ session: { enabled: false } }), 'src/a.ts': lines(10) });
    await hook('session-start', r, state);
    r.write({ 'src/a.ts': lines(40) });
    await hook('stop', r, state);
    await hook('session-end', r, state);
    assert.ok(!existsSync(historyPath(r.dir)), 'off by default');

    r.commit(T0 + DAY, { '.codegrowth.json': JSON.stringify({ session: { enabled: false }, ai: { track: true } }) });
    await hook('session-start', r, state, 's2');
    r.write({ 'src/a.ts': lines(100), 'test/a.test.ts': lines(20) });
    const stop = await hook('stop', r, state, 's2');
    assert.equal(stop.stdout, '', 'warnings stay off');
    let h = loadHistory(r.dir);
    assert.equal(h.length, 1, 'recorded on Stop, in case SessionEnd never comes');
    assert.equal(h[0].net, 80);
    r.write({ 'src/a.ts': lines(110) });
    await hook('session-end', r, state, 's2');
    h = loadHistory(r.dir);
    assert.equal(h.length, 1);
    assert.deepEqual([h[0].net, h[0].byCategory.source, h[0].byCategory.tests], [90, 70, 20]);
    assert.ok(JSON.parse(readFileSync(historyPath(r.dir), 'utf8')).version === 1);
  } finally { r.cleanup(); rmSync(state, { recursive: true, force: true }); }
});

test('ai command and the snapshot line', async () => {
  const r = repoWithHistory();
  try {
    const res = await run(['ai', '--days', '365', '--json'], r.dir);
    assert.equal(res.code, 0, res.stderr);
    const rep = JSON.parse(res.stdout);
    assert.equal(rep.trailers.commits, 2);
    assert.equal(rep.days, 365);
    assert.match((await run(['ai'], r.dir)).stdout, /^Code growth this week: /);
    await assert.rejects(run(['ai', '--days', '0'], r.dir), /--days must be a whole number from 1 to 365/);

    assert.doesNotMatch((await run(['snapshot'], r.dir)).stdout, /Claude Code sessions/);
    assert.equal(JSON.parse((await run(['snapshot', '--json'], r.dir)).stdout).ai, undefined);
    r.commit(T0 + 13 * DAY, { '.codegrowth.json': JSON.stringify({ ai: { track: true } }) });
    assert.match((await run(['snapshot'], r.dir)).stdout, /No Claude Code sessions recorded this week\./);
    assert.equal(JSON.parse((await run(['snapshot', '--json'], r.dir)).stdout).ai.tracking, true);
  } finally { r.cleanup(); }
});

test('recentCommits ignores generated file changes using HEAD attributes', () => {
  const r = new FixtureRepo();
  try {
    r.commit(T0, { '.gitattributes': 'gen/api.js linguist-generated\n', 'gen/api.js': lines(300), 'app.js': lines(20) });
    r.commit(T0 + DAY, { 'gen/api.js': lines(900) });
    const config = loadConfig(r.dir);
    const [last] = recentCommits(r.dir, config, T0 + 1);
    assert.equal(last.added, 0);
    config.gitattributes = false;
    assert.equal(recentCommits(r.dir, config, T0 + 1)[0].added, 600);
  } finally { r.cleanup(); }
});
