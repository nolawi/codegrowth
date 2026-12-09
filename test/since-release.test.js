import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FixtureRepo, lines, T0, DAY } from './fixture.js';
import { loadConfig } from '../src/config.js';
import { lastRelease, growthSinceRelease, sinceReleaseText } from '../src/since-release.js';
import { summaryLine } from '../src/readme.js';
import { run } from './helpers.js';

const CFG = JSON.stringify({ compareTo: 'last-release' });

function released() {
  const r = new FixtureRepo();
  r.commit(T0, { '.codegrowth.json': CFG, 'README.md': '# Lib\n', 'src/a.ts': lines(500) }).tag('v1.0.0');
  r.commit(T0 + 7 * DAY, { 'src/b.ts': lines(300) }).tag('v1.1.0');
  r.commit(T0 + 14 * DAY, { 'src/a.ts': lines(400) }).tag('v1.0.1'); // backport-style name, newer commit
  r.commit(T0 + 21 * DAY, { 'src/c.ts': lines(150) }).tag('stable');
  r.commit(T0 + 28 * DAY, { 'src/d.ts': lines(50) });
  return r;
}

test('lastRelease picks the highest version tag and ignores non-version tags', () => {
  const r = released();
  try {
    assert.equal(lastRelease(r.dir).name, 'v1.1.0', 'semver order, and "stable" is not a release');
    assert.equal(lastRelease(r.dir, 'HEAD~4').name, 'v1.0.0', 'only tags that are ancestors of the rev');
    const s = growthSinceRelease(r.dir, loadConfig(r.dir));
    // v1.1.0 = 500 + 300 + README + config; HEAD = 400 + 300 + 150 + 50 + 2.
    assert.deepEqual([s.tag, s.before, s.after, s.delta, s.atHead], ['v1.1.0', 802, 902, 100, false]);
    assert.equal(sinceReleaseText(s), '+100 lines (+12%) since v1.1.0');
  } finally { r.cleanup(); }
});

test('no tags means no comparison', () => {
  const r = new FixtureRepo();
  try {
    r.commit(T0, { '.codegrowth.json': CFG, 'a.py': lines(10) });
    assert.equal(growthSinceRelease(r.dir, loadConfig(r.dir)), null);
  } finally { r.cleanup(); }
});

test('check, readme and the PR comment report growth since the last release', async () => {
  const r = released();
  try {
    const check = await run(['check'], r.dir);
    assert.match(check.stdout, /^Code size: 902 lines, \+100 lines \(\+12%\) since v1\.1\.0\.\n/);
    const json = JSON.parse((await run(['check', '--json'], r.dir)).stdout);
    assert.equal(json.sinceRelease.tag, 'v1.1.0');

    assert.equal((await run(['readme', '--by', 'week'], r.dir)).code, 0);
    const md = readFileSync(join(r.dir, 'README.md'), 'utf8');
    assert.match(md, /\*\*Code size:\*\* 902 lines \(\+100 lines \(\+12%\) since v1\.1\.0\)/);
    assert.match(readFileSync(join(r.dir, '.codegrowth', 'growth-light.svg'), 'utf8'), /\+12% since v1\.1\.0/);

    const pr = await run(['diff', 'HEAD~1', '--markdown'], r.dir);
    assert.match(pr.stdout, /Since v1\.1\.0, with this PR: 802 → 902 lines \(\+100, \+12%\)\./);
    assert.equal(JSON.parse((await run(['diff', 'HEAD~1', '--json'], r.dir)).stdout).sinceRelease.delta, 100);

    // The default keeps the old behaviour.
    writeFileSync(join(r.dir, '.codegrowth.json'), '{}');
    assert.doesNotMatch((await run(['check'], r.dir)).stdout, /since v1/);
    assert.equal(JSON.parse((await run(['check', '--json'], r.dir)).stdout).sinceRelease, undefined);
    assert.doesNotMatch((await run(['diff', 'HEAD~1', '--markdown'], r.dir)).stdout, /Since v1/);
  } finally { r.cleanup(); }
});

test('check says so when there is no release yet; config is validated', async () => {
  const r = new FixtureRepo();
  try {
    r.commit(T0, { '.codegrowth.json': CFG, 'a.py': lines(10) });
    r.commit(T0 + DAY, { 'b.py': lines(10) });
    assert.match((await run(['check'], r.dir)).stdout, /no release tags are reachable from HEAD yet/);
    writeFileSync(join(r.dir, '.codegrowth.json'), JSON.stringify({ compareTo: 'tag' }));
    assert.throws(() => loadConfig(r.dir), /"compareTo" must be "previous" or "last-release"/);
  } finally { r.cleanup(); }
});

test('summaryLine keeps "since <first point>" without a release', () => {
  const snap = { points: [{ label: 'a', totals: { source: 100, tests: 0, docs: 0, config: 0, total: 100 } }, { label: 'b', totals: { source: 150, tests: 0, docs: 0, config: 0, total: 150 } }] };
  assert.match(summaryLine(snap), /\(\+50% since a\)/);
  assert.match(summaryLine(snap, { tag: 'v2.0.0', delta: 20, pct: 15.4 }), /\(\+20 lines \(\+15%\) since v2\.0\.0\)/);
});
