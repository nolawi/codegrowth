import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { computeAlerts, fileGrowth, unusualPoints } from '../src/alerts.js';
import { growthChartSvg } from '../src/sparkline.js';
import { DEFAULT_CONFIG } from '../src/config.js';
import { FixtureRepo, lines, T0, DAY } from './fixture.js';
import { run } from './helpers.js';

const T = DEFAULT_CONFIG.alerts;

function pt(label, { source = 0, tests = 0, docs = 0, config = 0, deps = 0, dirs } = {}) {
  const total = source + tests + docs + config;
  return { label, totals: { source, tests, docs, config, total }, deps, dirs: dirs || { src: source, test: tests } };
}

const ids = (alerts) => alerts.map((a) => a.id).sort();

test('steady growth raises nothing', () => {
  const snap = { points: [0, 1, 2, 3, 4].map((i) => pt(`w${i}`, { source: 10000 + i * 300, tests: 3000 + i * 90 })) };
  assert.deepEqual(computeAlerts(snap, T), []);
});

test('a spike above the limit and above the baseline', () => {
  const points = [0, 1, 2, 3].map((i) => pt(`w${i}`, { source: 10000 + i * 200, tests: 3000 + i * 60 }));
  points.push(pt('w4', { source: 14000, tests: 3300 }));
  const a = computeAlerts({ points }, T);
  assert.deepEqual(ids(a), ['above-baseline', 'growth-spike', 'concentrated-growth'].sort());
  assert.match(a.find((x) => x.id === 'growth-spike').message, /Code grew \+26% \(\+3\.5k lines\) since w3, above the 25% limit/);
  assert.match(a.find((x) => x.id === 'concentrated-growth').message, /^src\/ accounts for 97% of new lines since w3/);
});

test('alerts.disable turns off alerts by id', () => {
  const points = [0, 1, 2, 3].map((i) => pt(`w${i}`, { source: 10000 + i * 200, tests: 3000 + i * 60 }));
  points.push(pt('w4', { source: 14000, tests: 3300 }));
  const a = computeAlerts({ points }, { ...T, disable: ['growth-spike', 'concentrated-growth'] });
  assert.deepEqual(ids(a), ['above-baseline']);
});

test('tests outpacing source', () => {
  const points = [pt('a', { source: 5000, tests: 2000 }), pt('b', { source: 5100, tests: 2600 }), pt('c', { source: 5200, tests: 3200 })];
  const a = computeAlerts({ points }, { ...T, maxGrowthPct: 100 });
  assert.ok(ids(a).includes('tests-outpace-source'));
  assert.match(a.find((x) => x.id === 'tests-outpace-source').message, /Tests grew \+60% since a while source grew \+4%/);
});

test('small changes in a big codebase are not material', () => {
  const points = [pt('a', { source: 100000, tests: 50000 }), pt('b', { source: 100000, tests: 51000 })];
  assert.deepEqual(computeAlerts({ points }, T), []);
});

test('dependency bursts', () => {
  const points = [pt('a', { source: 1000, deps: 10 }), pt('b', { source: 1000, deps: 17 })];
  const a = computeAlerts({ points }, T);
  assert.deepEqual(ids(a), ['deps-jump']);
  assert.match(a[0].message, /^7 dependencies added since a \(now 17\)/);
});

test('fixture repo: one directory and file dominate growth; check and readme surface it', async () => {
  const r = new FixtureRepo();
  try {
    r.commit(T0, { 'README.md': '# X\n', 'src/core/a.ts': lines(400), 'src/ui/b.ts': lines(400), 'test/a.test.ts': lines(200) });
    r.commit(T0 + 7 * DAY, { 'src/core/a.ts': lines(420) });
    r.commit(T0 + 14 * DAY, { 'src/ui/b.ts': lines(430) });
    r.commit(T0 + 21 * DAY, { 'src/core/a.ts': lines(450) });
    r.commit(T0 + 28 * DAY, { 'src/gen/huge.ts': lines(900), 'src/ui/b.ts': lines(450) });

    const res = await run(['check', '--by', 'week', '--json'], r.dir);
    const alerts = JSON.parse(res.stdout).alerts;
    const conc = alerts.find((a) => a.id === 'concentrated-growth');
    assert.ok(conc, res.stdout);
    assert.equal(conc.data.dir, 'src/gen');
    assert.match(conc.message, /Biggest: src\/gen\/huge\.ts \(\+900\)/);
    assert.ok(alerts.some((a) => a.id === 'growth-spike'));

    assert.equal((await run(['check', '--by', 'week'], r.dir)).code, 0);
    assert.equal((await run(['check', '--by', 'week', '--fail'], r.dir)).code, 1);

    await run(['readme', '--by', 'week', '--no-svg'], r.dir);
    const md = readFileSync(join(r.dir, 'README.md'), 'utf8');
    assert.match(md, /\n> ⚠️ Code grew/);
    assert.ok(md.split('\n').length <= 18);
  } finally { r.cleanup(); }
});

test('fileGrowth lists added, grown and removed files', () => {
  const fl = (o) => new Map(Object.entries(o).map(([p, n]) => [p, { lines: n, category: 'source' }]));
  const a = { label: 'a' }; Object.defineProperty(a, 'fileLines', { value: fl({ 'x.js': 10, 'y.js': 5 }) });
  const b = { label: 'b' }; Object.defineProperty(b, 'fileLines', { value: fl({ 'x.js': 30, 'z.js': 7 }) });
  assert.deepEqual(fileGrowth({ points: [a, b] }).map((f) => [f.path, f.delta]), [['x.js', 20], ['z.js', 7], ['y.js', -5]]);
});

test('unusual points: growth and drops far outside the repo\'s own pace', () => {
  const totals = [10000, 10200, 10400, 13400, 13600, 13800, 11000, 11200];
  const points = totals.map((v, i) => pt(`w${i}`, { source: v }));
  const odd = unusualPoints({ by: 'week', points }, T);
  assert.deepEqual(odd.map((u) => [u.index, u.kind, u.factor]), [[3, 'growth', 15], [6, 'drop', 14]]);
  assert.equal(odd[0].reason, '+3k lines from w2 to w3, 15x the usual pace (+200 per interval)');
  assert.equal(odd[1].reason, '-2.8k lines from w5 to w6, a drop 14x the usual pace (+200 per interval)');

  const a = computeAlerts({ by: 'week', points }, T).find((x) => x.id === 'unusual-growth');
  assert.match(a.message, /^Unusual points: \+3k lines from w2 to w3, 15x .*; -2\.8k lines from w5 to w6, a drop 14x/);
  assert.equal(a.data.points.length, 2);

  // Small changes, too few points, a factor of 0 and a flat repo flag nothing.
  assert.deepEqual(unusualPoints({ points: [1000, 1005, 1010, 1160, 1165].map((v, i) => pt(`w${i}`, { source: v })) }, T), [], '+150 is under minLines');
  assert.deepEqual(unusualPoints({ points: points.slice(0, 3) }, T), []);
  assert.deepEqual(unusualPoints({ points }, { ...T, unusualFactor: 0 }), []);
  assert.deepEqual(unusualPoints({ points: points.map((p) => pt(p.label, { source: 5000 })) }, T), []);
  assert.ok(!computeAlerts({ points }, { ...T, disable: ['unusual-growth'] }).some((x) => x.id === 'unusual-growth'));
});

test('unusual points: relative points compare per day; the latest is left to above-baseline', () => {
  const day = 86400;
  const mk = (label, daysAgo, source) => ({ ...pt(label, { source }), time: 1e9 - daysAgo * day });
  // 30 days of +10/day, then +2k over the last day.
  const points = [mk('1 month ago', 30, 10000), mk('2 weeks ago', 14, 10160), mk('1 week ago', 7, 10230), mk('1 day ago', 1, 10290), mk('now', 0, 12290)];
  const odd = unusualPoints({ by: 'ago', points }, T);
  assert.deepEqual(odd.map((u) => u.index), [4]);
  assert.match(odd[0].reason, /a day\)$/);
  const alerts = computeAlerts({ by: 'ago', points }, T);
  assert.ok(alerts.some((x) => x.id === 'above-baseline'));
  assert.ok(!alerts.some((x) => x.id === 'unusual-growth'), 'not reported twice');
});

test('the chart marks unusual points in both styles', () => {
  const points = [10000, 10200, 10400, 13400, 13600].map((v, i) => pt(`w${i}`, { source: v }));
  const marks = [{ index: 3, factor: 15, kind: 'growth' }, { index: 4, factor: 4, kind: 'drop' }, { index: 9, factor: 2, kind: 'growth' }];
  for (const kind of ['line', 'area']) {
    const svg = growthChartSvg(points, 'light', { kind, marks });
    assert.ok(svg.includes('▲ 15x'), kind);
    assert.ok(svg.includes('▼ 4x'), kind);
    assert.equal([...svg.matchAll(/stroke-dasharray="3 3"/g)].length, 2, 'out-of-range marks are skipped');
    assert.ok(svg.lastIndexOf('▲ 15x') > svg.lastIndexOf('<polyline'), 'drawn over the series');
  }
  assert.doesNotMatch(growthChartSvg(points, 'light'), /stroke-dasharray/);
});

test('test ratios report a material absolute drop and skip missing source', () => {
  const points = [pt('before', { source: 100, tests: 50 }), pt('after', { source: 200, tests: 50 })];
  const alert = computeAlerts({ points }, T).find((a) => a.id === 'test-ratio-drop');
  assert.match(alert.message, /0.25 per source line, down from 0.50/);
  assert.equal(alert.data.drop, 0.25);
  assert.equal(computeAlerts({ points }, { ...T, maxTestRatioDrop: 0 }).some((a) => a.id === 'test-ratio-drop'), false);
  points[1] = pt('empty', { tests: 50 });
  assert.equal(computeAlerts({ points }, T).some((a) => a.id === 'test-ratio-drop'), false);
});
