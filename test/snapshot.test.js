import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { FixtureRepo, lines, T0, DAY } from './fixture.js';
import { snapshot, selectPoints, dirKey } from '../src/snapshot.js';
import { DEFAULT_CONFIG, merge } from '../src/config.js';
import { summaryLine } from '../src/readme.js';
import { run } from './helpers.js';

const cfg = merge(DEFAULT_CONFIG, {});

test('history windows limit commits and tags before sampling and keep HEAD', () => {
  const r = new FixtureRepo();
  try {
    r.commit(T0, { 'a.js': lines(1) }).tag('v1.0.0');
    r.commit(T0 + 14 * DAY, { 'a.js': lines(2) }).tag('v1.1.0');
    r.commit(T0 + 21 * DAY, { 'a.js': lines(3) });
    const now = T0 + 21 * DAY;
    const config = merge(cfg, { by: 'commit', window: '1w' });
    const snap = snapshot(r.dir, config, { now });
    assert.deepEqual(snap.points.map((p) => p.time), [now - 7 * DAY, now]);
    assert.match(summaryLine(snap), /in the last week/);
    assert.equal(snapshot(r.dir, config, { now, window: 'all' }).points.length, 3);
    const tagged = selectPoints(r.dir, { by: 'tag', window: '1w', now });
    assert.deepEqual(tagged.points.map((p) => p.label), ['v1.1.0', 'HEAD']);
    const stale = selectPoints(r.dir, { by: 'tag', window: '1w', now: now + 30 * DAY });
    assert.deepEqual(stale.points.map((p) => p.label), ['HEAD']);
  } finally { r.cleanup(); }
});

test('snapshot --since overrides the configured window and validates input', async () => {
  const r = new FixtureRepo();
  try {
    r.commit(T0, { 'a.js': lines(1), '.codegrowth.json': '{"by":"commit","window":"1w"}' });
    r.commit(T0 + 10 * DAY, { 'a.js': lines(2) });
    const result = await run(['snapshot', '--since', 'all', '--json'], r.dir);
    assert.equal(JSON.parse(result.stdout).points.length, 2);
    await assert.rejects(run(['snapshot', '--since', '2mo'], r.dir), /--since must be one of/);
  } finally { r.cleanup(); }
});

test('weekly snapshot counts lines per category at each point', () => {
  const r = new FixtureRepo();
  try {
    r.commit(T0, { 'src/a.js': lines(100), 'README.md': lines(10) });
    r.commit(T0 + 7 * DAY, { 'src/b.js': lines(50), 'test/a.test.js': lines(30) });
    r.commit(T0 + 14 * DAY, { 'package-lock.json': lines(5000), 'node_modules/x/i.js': lines(999), 'package.json': '{"dependencies":{"a":"1","b":"1"}}\n' });
    r.commit(T0 + 21 * DAY, { 'src/a.js': null });
    const snap = snapshot(r.dir, cfg, { by: 'week', points: 4 });
    assert.equal(snap.by, 'week');
    assert.equal(snap.points.length, 4);
    const totals = snap.points.map((p) => p.totals.total);
    assert.deepEqual(totals, [110, 190, 191, 91]);
    const p2 = snap.points[2];
    assert.deepEqual(p2.totals, { source: 150, tests: 30, docs: 10, config: 1, total: 191 });
    assert.equal(p2.deps, 2);
    assert.equal(p2.skipped, 2, 'lock file and node_modules');
    assert.deepEqual(snap.points[3].dirs, { src: 50, test: 30, '(root)': 11 });
    assert.ok(snap.points[3].fileLines instanceof Map);
    assert.equal(JSON.parse(JSON.stringify(snap)).points[3].fileLines, undefined);
  } finally { r.cleanup(); }
});

test('auto picks tags when there are enough, then appends HEAD', () => {
  const r = new FixtureRepo();
  try {
    for (let i = 0; i < 6; i++) r.commit(T0 + i * 30 * DAY, { [`src/f${i}.py`]: lines(10) }).tag(`v0.${i}.0`);
    r.commit(T0 + 200 * DAY, { 'src/late.py': lines(5) });
    const { by, points } = selectPoints(r.dir, { by: 'auto', points: 4 });
    assert.equal(by, 'tag');
    assert.deepEqual(points.map((p) => p.label), ['v0.3.0', 'v0.4.0', 'v0.5.0', 'HEAD']);
  } finally { r.cleanup(); }
});

test('auto: evenly spaced commits for a repo made in one day', () => {
  const young = new FixtureRepo();
  try {
    for (let i = 0; i < 10; i++) young.commit(T0 + i * 3600, { 'a.js': lines(i + 1) });
    const y = selectPoints(young.dir, { by: 'auto', points: 4, now: T0 + 10 * 3600 });
    assert.equal(y.by, 'commit');
    assert.equal(y.points.length, 4);
    assert.equal(new Set(y.points.map((p) => p.label)).size, 4, 'labels are unique');
  } finally { young.cleanup(); }
});

test('commit: close commits get finer labels instead of a SHA', () => {
  const r = new FixtureRepo();
  try {
    const now = T0 + 6 * 3600;
    r.commit(T0, { 'a.js': lines(1) });
    r.commit(T0 + 3600 + 600, { 'a.js': lines(2) }); // 4 h 50 min before now
    r.commit(T0 + 3600 + 1500, { 'a.js': lines(3) }); // 4 h 35 min before now
    r.commit(now, { 'a.js': lines(4) });
    const { points } = selectPoints(r.dir, { by: 'commit', points: 4, now });
    assert.deepEqual(points.map((p) => p.label), ['6 hours ago', '4 h 50 min ago', '4 h 35 min ago', 'now']);
  } finally { r.cleanup(); }
});

test('day: the last commit of each day that has commits', () => {
  const r = new FixtureRepo();
  try {
    // Commits on days 0, 0, 1 and 3; "now" is day 3 evening.
    r.commit(T0, { 'a.js': lines(1) });
    r.commit(T0 + 3600, { 'a.js': lines(2) });
    r.commit(T0 + DAY, { 'a.js': lines(3) });
    r.commit(T0 + 3 * DAY, { 'a.js': lines(4) });
    const { by, points } = selectPoints(r.dir, { by: 'day', now: T0 + 3 * DAY + 3600 });
    assert.equal(by, 'day');
    assert.deepEqual(points.map((p) => p.label), ['3 days ago', '2 days ago', 'now']);
    assert.equal(points[0].time, T0 + 3600);
  } finally { r.cleanup(); }
});

test('auto: "now, 1 week ago, 1 month ago ..." for an older repo without releases', () => {
  const r = new FixtureRepo();
  try {
    for (let i = 0; i < 12; i++) r.commit(T0 + i * 30 * DAY, { 'a.js': lines(i + 1) });
    for (let i = 1; i <= 10; i++) r.commit(T0 + 330 * DAY + i * DAY, { 'a.js': lines(20 + i) });
    const now = T0 + 341 * DAY;
    const { by, points } = selectPoints(r.dir, { by: 'auto', points: 8, now });
    assert.equal(by, 'ago');
    assert.deepEqual(points.map((p) => p.label),
      ['first commit', '6 months ago', '3 months ago', '2 months ago', '1 month ago', '1 week ago', '3 days ago', 'now']);
    // Each point is the last commit at or before its moment.
    const weekAgo = points.find((p) => p.label === '1 week ago');
    assert.equal(weekAgo.time, T0 + 334 * DAY);
  } finally { r.cleanup(); }
});

test('ago: quiet stretches collapse into one point', () => {
  const r = new FixtureRepo();
  try {
    r.commit(T0, { 'a.js': lines(1) });
    r.commit(T0 + 40 * DAY, { 'a.js': lines(2) });
    const { points } = selectPoints(r.dir, { by: 'ago', now: T0 + 45 * DAY });
    // Nothing changed in the last 5 days, so "1 day ago" and "3 days ago" fold into
    // "now"; the first commit was still the state 1 week ago, which is the label kept.
    assert.deepEqual(points.map((p) => p.label), ['1 week ago', 'now']);
  } finally { r.cleanup(); }
});

test('auto: months for week/month config still work explicitly', () => {
  const old = new FixtureRepo();
  try {
    for (let i = 0; i < 12; i++) old.commit(T0 + i * 30 * DAY, { 'a.js': lines(i + 1) });
    const o = selectPoints(old.dir, { by: 'month', points: 8 });
    assert.equal(o.by, 'month');
    assert.equal(o.points.length, 8);
  } finally { old.cleanup(); }
});

test('history shorter than the window yields fewer points', () => {
  const r = new FixtureRepo();
  try {
    r.commit(T0, { 'a.js': lines(1) });
    r.commit(T0 + 8 * DAY, { 'a.js': lines(2) });
    const { points } = selectPoints(r.dir, { by: 'week', points: 8 });
    assert.equal(points.length, 2);
  } finally { r.cleanup(); }
});

test('dirKey groups monorepo packages', () => {
  assert.equal(dirKey('README.md'), '(root)');
  assert.equal(dirKey('server/api.go'), 'server');
  assert.equal(dirKey('packages/ui/src/button.tsx'), 'packages/ui');
  assert.equal(dirKey('src/main.rs'), 'src');
});

test('snapshot command prints a table or JSON, and fails clearly outside git', async () => {
  const r = new FixtureRepo();
  try {
    r.commit(T0, { 'main.go': lines(20) });
    const t = await run(['snapshot'], r.dir);
    assert.equal(t.code, 0);
    assert.match(t.stdout, /point\s+source\s+tests/);
    const j = await run(['snapshot', '--json'], r.dir);
    assert.equal(JSON.parse(j.stdout).points[0].totals.source, 20);
  } finally { r.cleanup(); }
  const os = await import('node:os');
  await assert.rejects(run(['snapshot'], os.tmpdir()), /not a git repository/);
});

test('semver tags sort by version, not by date', () => {
  const r = new FixtureRepo();
  try {
    r.commit(T0, { 'a.js': lines(1) }).tag('v1.0.0');
    r.commit(T0 + DAY, { 'a.js': lines(2) }).tag('v1.1.0');
    r.commit(T0 + 2 * DAY, { 'a.js': lines(3) }).tag('v1.0.1');
    r.commit(T0 + 3 * DAY, { 'a.js': lines(4) }).tag('v2.0.0-rc.1');
    r.commit(T0 + 4 * DAY, { 'a.js': lines(5) }).tag('v2.0.0');
    const { points } = selectPoints(r.dir, { by: 'tag', points: 8 });
    // With 4+ stable releases, prereleases are left out.
    assert.deepEqual(points.map((p) => p.label), ['v1.0.0', 'v1.0.1', 'v1.1.0', 'v2.0.0']);
  } finally { r.cleanup(); }
});

test('prereleases are kept when there are few stable releases', () => {
  const r = new FixtureRepo();
  try {
    r.commit(T0, { 'a.js': lines(1) }).tag('v1.0.0');
    r.commit(T0 + DAY, { 'a.js': lines(2) }).tag('v2.0.0-alpha.1');
    r.commit(T0 + 2 * DAY, { 'a.js': lines(3) }).tag('v2.0.0-alpha.2');
    r.commit(T0 + 3 * DAY, { 'a.js': lines(4) }).tag('v2.0.0');
    const { points } = selectPoints(r.dir, { by: 'tag', points: 8 });
    assert.deepEqual(points.map((p) => p.label), ['v1.0.0', 'v2.0.0-alpha.1', 'v2.0.0-alpha.2', 'v2.0.0']);
  } finally { r.cleanup(); }
});

test('a status line on interactive terminals only, erased when done', async () => {
  const { main } = await import('../src/cli.js');
  const r = new FixtureRepo();
  try {
    r.commit(T0, { 'a.js': lines(1) });
    r.commit(T0 + DAY, { 'a.js': lines(2) });
    const go = async (args, isTTY) => {
      let err = '';
      let out = '';
      const io = { cwd: r.dir, stdout: { write: (s) => { out += s; } }, stderr: { isTTY, write: (s) => { err += s; } } };
      assert.equal(await main(args, io), 0);
      return { err, out };
    };
    const tty = await go(['snapshot'], true);
    assert.match(tty.err, /^measuring \d+ points? \(by \w+\)\.\.\.\r\x1b\[K$/);
    assert.doesNotMatch(tty.out, /measuring/);
    assert.equal((await go(['snapshot', '--json'], true)).err, '');
    assert.equal((await go(['snapshot'], false)).err, '');
  } finally { r.cleanup(); }
});

const cliPath = fileURLToPath(new URL('../cli/codegrowth.js', import.meta.url));

function invokeCli(args, cwd) {
  return spawnSync(process.execPath, [cliPath, ...args], { cwd, encoding: 'utf8' });
}

test('snapshot, readme, check and prune reject points outside 2 to 52', () => {
  const r = new FixtureRepo();
  try {
    r.commit(T0, { 'src/a.js': lines(1) });
    for (const args of [['snapshot', '--points=53'], ['snapshot', '--points=2.5'], ['readme', '--check', '--points=1'], ['check', '--points=1'], ['prune', '--points=1']]) {
      const { status, stdout, stderr } = invokeCli(args, r.dir);
      assert.equal(status, 2, `${args.join(' ')}: ${stderr}`);
      assert.equal(stdout, '');
      assert.match(stderr, /--points must be a whole number from 2 to 52/);
    }
  } finally { r.cleanup(); }
});

test('snapshot accepts both points boundaries', async () => {
  const r = new FixtureRepo();
  try {
    r.commit(T0, { 'src/a.js': lines(1) });
    r.commit(T0 + DAY, { 'src/a.js': lines(2) });
    for (const points of ['2', '52']) {
      const { code, stdout, stderr } = await run(['snapshot', '--json', '--by', 'commit', `--points=${points}`], r.dir);
      assert.equal(code, 0, stderr);
      assert.equal(JSON.parse(stdout).points.length, 2);
    }
  } finally { r.cleanup(); }
});

test('snapshot reads the attributes from each measured commit', () => {
  const r = new FixtureRepo();
  try {
    r.commit(T0, { 'gen/output.js': lines(5), 'site/sample.js': lines(2) });
    r.commit(T0 + DAY, { '.gitattributes': 'gen/** linguist-generated\nsite/** linguist-documentation\n' });
    r.write({ '.gitattributes': '*.js -linguist-generated -linguist-documentation\n' });
    const options = { by: 'commit', points: 2 };
    const snap = snapshot(r.dir, DEFAULT_CONFIG, options);
    assert.deepEqual(snap.points.map(({ totals }) => [totals.source, totals.docs]), [[7, 0], [0, 2]]);
    assert.deepEqual(snapshot(r.dir, { ...DEFAULT_CONFIG, gitattributes: false }, options)
      .points.map(({ totals }) => totals.source), [7, 7]);
  } finally { r.cleanup(); }
});

test('growth leaders rank net changes and exclude shrinking paths', async () => {
  const { growthLeaders } = await import('../src/leaders.js');
  const before = { dirs: { src: 5, docs: 3 }, fileLines: new Map([['a', { lines: 5 }]]) };
  const after = { dirs: { src: 9, docs: 1 }, fileLines: new Map([['a', { lines: 2 }], ['b', { lines: 4 }]]) };
  assert.deepEqual(growthLeaders(before, after), { folders: [{ path: 'src', delta: 4 }], files: [{ path: 'b', delta: 4 }] });

});

test('snapshot rates normalize uneven intervals and handle equal timestamps', async () => {
  const { growthRates } = await import('../src/rates.js');
  const points = [
    { label: 'a', time: 0, totals: { total: 10 } },
    { label: 'b', time: 14 * DAY, totals: { total: 30 } },
    { label: 'c', time: 14 * DAY, totals: { total: 25 } },
  ];
  assert.deepEqual(growthRates(points, 'week').map((r) => r.rate), [10, null]);
  assert.deepEqual(growthRates(points, 'month').map((r) => r.rate), [20 * 30 / 14, null]);
  const r = new FixtureRepo();
  try {
    r.commit(T0, { 'a.js': lines(10) });
    r.commit(T0 + 7 * DAY, { 'a.js': lines(20) });
    const result = await run(['snapshot', '--by', 'week', '--rate', 'week', '--json'], r.dir);
    assert.equal(JSON.parse(result.stdout).rates.at(-1).rate, 10);
    await assert.rejects(run(['snapshot', '--rate', 'year'], r.dir), /--rate must be/);
  } finally { r.cleanup(); }
});
