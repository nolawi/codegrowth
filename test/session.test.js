import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FixtureRepo, lines, T0 } from './fixture.js';
import { main } from '../src/cli.js';
import { loadHistory } from '../src/ai.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

async function hook(event, repo, stateDir, sessionId = 's1') {
  let stdout = '';
  let stderr = '';
  const io = {
    cwd: repo.dir,
    stateDir,
    stdinText: JSON.stringify({ session_id: sessionId, cwd: repo.dir, hook_event_name: event }),
    stdout: { write: (s) => { stdout += s; } },
    stderr: { write: (s) => { stderr += s; } },
  };
  const code = await main(['hook', event], io);
  return { code, stdout, stderr, json: stdout.trim() ? JSON.parse(stdout) : null };
}

function setup(config = { session: { maxLines: 100 } }) {
  const r = new FixtureRepo();
  r.commit(T0, { '.codegrowth.json': JSON.stringify(config), 'src/a.ts': lines(50), 'src/dirty.ts': lines(10) });
  const state = mkdtempSync(join(tmpdir(), 'codegrowth-state-'));
  return { r, state, done: () => { r.cleanup(); rmSync(state, { recursive: true, force: true }); } };
}

test('session-start prints nothing; small sessions stay quiet', async () => {
  const { r, state, done } = setup();
  try {
    const s = await hook('session-start', r, state);
    assert.equal(s.code, 0);
    assert.equal(s.stdout, '', 'SessionStart stdout would become model context');
    r.write({ 'src/a.ts': lines(80) });
    assert.equal((await hook('stop', r, state)).stdout, '');
    assert.equal((await hook('session-end', r, state)).stdout, '');
    assert.deepEqual(readdirSync(state).filter((f) => f.endsWith('.json')), [], 'state cleaned up');
  } finally { done(); }
});

test('stop warns once per threshold crossing; edits made before the session are not counted', async () => {
  const { r, state, done } = setup();
  try {
    r.write({ 'src/dirty.ts': lines(500) }); // local edit before the session: +490 that is not ours
    await hook('session-start', r, state);

    r.write({ 'src/new.ts': lines(60), 'src/dirty.ts': lines(520), 'package-lock.json': lines(5000) });
    assert.equal((await hook('stop', r, state)).stdout, '', '+80 is under the 100-line limit; lock file ignored');

    r.write({ 'src/new.ts': lines(120) });
    const first = await hook('stop', r, state);
    assert.match(first.json.systemMessage, /^codegrowth: this session grew the code by \+140 lines \(source \+140\) across 2 files, over the 100-line limit\. Biggest: src\/new\.ts \(\+120\)\./);
    assert.match(first.json.systemMessage, /\/codegrowth:prune/);

    r.write({ 'src/new.ts': lines(150) });
    assert.equal((await hook('stop', r, state)).stdout, '', 'already warned at this level');

    r.write({ 'src/more.test.ts': lines(80) });
    const second = await hook('stop', r, state);
    assert.match(second.json.systemMessage, /\+250 lines \(source \+170, tests \+80\)/);

    // Commits during the session still count; deletions offset growth.
    r.commit(T0 + 100, {}, 'wip');
    r.write({ 'src/a.ts': null });
    const end = await hook('session-end', r, state);
    assert.match(end.json.systemMessage, /grew the code by \+200 lines/);
  } finally { done(); }
});

test('session.enabled false turns the hook off; non-git dirs and bad input are ignored', async () => {
  const { r, state, done } = setup({ session: { enabled: false, maxLines: 1 } });
  try {
    await hook('session-start', r, state);
    r.write({ 'src/x.ts': lines(500) });
    assert.equal((await hook('stop', r, state)).stdout, '');
    assert.deepEqual(readdirSync(state), []);

    const notGit = { dir: tmpdir() };
    assert.equal((await hook('stop', notGit, state)).code, 0);
    let out = '';
    const code = await main(['hook', 'stop'], { cwd: tmpdir(), stdinText: 'not json', stateDir: state, stdout: { write: (s) => { out += s; } }, stderr: { write: () => {} } });
    assert.equal(code, 0);
    assert.equal(out, '');
    assert.equal((await main(['hook', 'bogus'], { cwd: tmpdir(), stdout: { write: () => {} }, stderr: { write: () => {} } })), 2);
  } finally { done(); }
});

test('the plugin options set the limit and can turn warnings off', async () => {
  const { r, state, done } = setup({ session: { maxLines: 10000 } });
  const saved = { ...process.env };
  try {
    process.env.CLAUDE_PLUGIN_OPTION_SESSION_MAX_LINES = '100';
    await hook('session-start', r, state);
    r.write({ 'src/x.ts': lines(150) });
    assert.match((await hook('stop', r, state)).json.systemMessage, /over the 100-line limit/);

    process.env.CLAUDE_PLUGIN_OPTION_SESSION_WARNINGS = 'false';
    r.write({ 'src/y.ts': lines(500) });
    assert.equal((await hook('stop', r, state)).stdout, '');
  } finally {
    for (const k of ['CLAUDE_PLUGIN_OPTION_SESSION_MAX_LINES', 'CLAUDE_PLUGIN_OPTION_SESSION_WARNINGS']) {
      if (k in saved) process.env[k] = saved[k]; else delete process.env[k];
    }
    done();
  }
});

test('CODEGROWTH_DISABLE and the repos-to-skip option silence the hooks', async () => {
  const { r, state, done } = setup({ session: { maxLines: 10 } });
  const saved = { ...process.env };
  try {
    await hook('session-start', r, state);
    r.write({ 'src/x.ts': lines(50) });
    process.env.CODEGROWTH_DISABLE = '1';
    assert.equal((await hook('stop', r, state)).stdout, '');
    delete process.env.CODEGROWTH_DISABLE;
    process.env.CLAUDE_PLUGIN_OPTION_DISABLED_REPOS = `/nowhere, ${dirname(r.dir)}`;
    assert.equal((await hook('stop', r, state)).stdout, '');
    process.env.CLAUDE_PLUGIN_OPTION_DISABLED_REPOS = `${r.dir}-other`;
    assert.match((await hook('stop', r, state)).json.systemMessage, /over the 10-line limit/);
  } finally {
    for (const k of ['CODEGROWTH_DISABLE', 'CLAUDE_PLUGIN_OPTION_DISABLED_REPOS']) {
      if (k in saved) process.env[k] = saved[k]; else delete process.env[k];
    }
    done();
  }
});

test('session.maxPct lowers the limit to a share of the codebase', async () => {
  const { r, state, done } = setup({ session: { maxLines: 10000, maxPct: 10 } });
  try {
    await hook('session-start', r, state); // codebase is about 60 lines, so the limit is about 6
    r.write({ 'src/x.ts': lines(20) });
    const msg = (await hook('stop', r, state)).json.systemMessage;
    const limit = Number(msg.match(/over the (\d+)-line limit/)[1]);
    assert.ok(limit >= 5 && limit <= 7, `limit ${limit}`);
  } finally { done(); }
  const quiet = setup({ session: { maxLines: 10000 } });
  try {
    await hook('session-start', quiet.r, quiet.state);
    quiet.r.write({ 'src/x.ts': lines(20) });
    assert.equal((await hook('stop', quiet.r, quiet.state)).stdout, '');
  } finally { quiet.done(); }
});

test('session.minRepoLines keeps the hooks quiet in repos smaller than that', async () => {
  // About 60 counted lines at session start, under the 1000-line minimum.
  const tiny = setup({ session: { minRepoLines: 1000 }, ai: { track: true } });
  try {
    await hook('session-start', tiny.r, tiny.state);
    tiny.r.write({ 'src/x.ts': lines(700) });
    const stop = await hook('stop', tiny.r, tiny.state);
    assert.equal(stop.code, 0);
    assert.equal(stop.stdout, '', '+700 is over the 500-line limit, but the repo is too small to warn');
    const end = await hook('session-end', tiny.r, tiny.state);
    assert.equal(end.code, 0);
    assert.equal(end.stdout, '');
    assert.equal(loadHistory(tiny.r.dir)[0].net, 700, 'ai.track still records');
  } finally { tiny.done(); }
  const big = setup({ session: { minRepoLines: 50 } });
  try {
    await hook('session-start', big.r, big.state);
    big.r.write({ 'src/x.ts': lines(700) });
    assert.match((await hook('stop', big.r, big.state)).json.systemMessage, /\+700 lines .*over the 500-line limit/);
  } finally { big.done(); }
  const off = setup({ session: { minRepoLines: 0 } });
  try {
    await hook('session-start', off.r, off.state);
    off.r.write({ 'src/x.ts': lines(700) });
    assert.match((await hook('stop', off.r, off.state)).json.systemMessage, /over the 500-line limit/, '0 keeps the old behavior');
  } finally { off.done(); }
});

test('session.minRepoLines counts a repo with no commits yet as empty', async () => {
  const r = new FixtureRepo();
  const state = mkdtempSync(join(tmpdir(), 'codegrowth-state-'));
  try {
    r.write({ '.codegrowth.json': JSON.stringify({ session: { minRepoLines: 1000 } }) });
    await hook('session-start', r, state);
    r.write({ 'src/x.ts': lines(700) });
    assert.equal((await hook('stop', r, state)).stdout, '');
  } finally { r.cleanup(); rmSync(state, { recursive: true, force: true }); }
});

test('plugin manifest and marketplace are well-formed', () => {
  const read = (p) => JSON.parse(readFileSync(join(ROOT, p), 'utf8'));
  const plugin = read('.claude-plugin/plugin.json');
  assert.equal(plugin.name, 'codegrowth');
  // Hooks read options as CLAUDE_PLUGIN_OPTION_<KEY>; keep the names in sync with src/session.js.
  assert.deepEqual(Object.keys(plugin.userConfig).sort(), ['disabled_repos', 'session_max_lines', 'session_warnings']);
  const market = read('.claude-plugin/marketplace.json');
  assert.equal(market.plugins[0].source, './');
  const skill = readFileSync(join(ROOT, 'skills/snapshot/SKILL.md'), 'utf8');
  assert.match(skill, /^---\r?\ndescription: .+\r?\n/);
  assert.ok(!readdirSync(ROOT).includes('bin'), 'a top-level bin/ keeps claude.ai and Cowork from installing the plugin');
});

test('session counts match snapshots when generated files change', async () => {
  const { startSession, measureSession } = await import('../src/session.js');
  const { loadConfig } = await import('../src/config.js');
  const r = new FixtureRepo();
  const state = mkdtempSync(join(tmpdir(), 'codegrowth-state-'));
  try {
    r.commit(T0, { '.gitattributes': 'gen/api.js linguist-generated\n', 'gen/api.js': lines(300), 'app.js': lines(20) });
    const config = loadConfig(r.dir);
    config.session.minRepoLines = 1;
    const session = startSession(r.dir, config, 'generated', state);
    assert.equal(session.baseLines, 21);
    r.write({ 'gen/api.js': lines(900) });
    assert.equal(measureSession(session, config).net, 0);
    config.gitattributes = false;
    assert.equal(startSession(r.dir, config, 'all', state).baseLines, 321);
  } finally { r.cleanup(); rmSync(state, { recursive: true, force: true }); }
});
