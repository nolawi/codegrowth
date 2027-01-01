import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FixtureRepo, lines, T0, DAY } from './fixture.js';
import { renderBlock, upsertBlock, writeReadme, START, END } from '../src/readme.js';
import { DEFAULT_CONFIG } from '../src/config.js';
import { sparklineSvg, growthChartSvg } from '../src/sparkline.js';
import { countLines } from '../src/classify.js';
import { run } from './helpers.js';

function fakeSnap(n, by = 'week') {
  return {
    by,
    points: Array.from({ length: n }, (_, i) => ({
      label: `2026-01-${String(i + 1).padStart(2, '0')}`,
      totals: { source: 1000 + i * 100, tests: 200 + i * 50, docs: 50, config: 10, total: 1260 + i * 150 },
      deps: 12,
    })),
  };
}

test('block stays compact: at most 15 lines and 5 columns', () => {
  const block = renderBlock(fakeSnap(8), { rows: 5, sparkline: { light: 'a.svg', dark: 'b.svg' } });
  const ls = block.split('\n');
  assert.ok(ls.length <= 15, `${ls.length} lines`);
  assert.equal(ls[0], START);
  assert.equal(ls[ls.length - 1], END);
  for (const l of ls.filter((x) => x.startsWith('|'))) assert.equal(l.split('|').length - 2, 5);
  assert.match(ls[1], /^\*\*Code size:\*\* 2\.3k lines \(\+83%? since 2026-01-01\) · source 1\.7k · tests 550 · 12 deps$/);
  assert.match(block, /#gh-light-mode-only\)!\[.*#gh-dark-mode-only\)$/m);
  assert.doesNotMatch(block, /<picture|<img|<source/);
});

test('upsert appends, then replaces in place, preserving surrounding text and CRLF', () => {
  const a = upsertBlock('# Title\n\nIntro.\n', `${START}\nv1\n${END}`);
  assert.equal(a, `# Title\n\nIntro.\n\n${START}\nv1\n${END}\n`);
  const withTail = a + '\n## More\n';
  const b = upsertBlock(withTail, `${START}\nv2\n${END}`);
  assert.equal(b, `# Title\n\nIntro.\n\n${START}\nv2\n${END}\n\n## More\n`);
  const crlf = upsertBlock('# T\r\n', `${START}\nx\n${END}`);
  assert.equal(crlf, `# T\r\n\r\n${START}\r\nx\r\n${END}\r\n`);
  assert.equal(upsertBlock('', 'B'), 'B\n');
  assert.throws(() => upsertBlock(`${START}\n`, 'B'), /only one of/);
  // Markers quoted in prose are not treated as the block.
  const prose = `Writes between \`${START}\` and \`${END}\`.\n\n## Stats\n\n${START}\nold\n${END}\n`;
  assert.equal(upsertBlock(prose, `${START}\nnew\n${END}`), prose.replace('old', 'new'));
  assert.equal(countLines(Buffer.from(prose)), 3, 'only the real block (and its separator line) is excluded');
});

test('the block itself is not counted as docs', () => {
  const text = `# T\n${START}\n1\n2\n3\n${END}\nend\n`;
  assert.equal(countLines(Buffer.from(text)), 2);
  assert.equal(countLines(Buffer.from(`# T\n\n${START}\n1\n${END}\n`)), 1, 'separator line too');
  assert.equal(countLines(Buffer.from(`# T\r\n\r\n${START}\r\n1\r\n${END}\r\n`)), 1, 'CRLF');
});

test('growth chart svg is deterministic, themed and labelled', () => {
  const pts = [
    { label: '1 month ago', totals: { source: 100, tests: 50, docs: 10, config: 5, total: 165 } },
    { label: '1 week ago 1234567', totals: { source: 200, tests: 60, docs: 10, config: 5, total: 275 } },
    { label: 'now', totals: { source: 400, tests: 300, docs: 12, config: 6, total: 718 } },
  ];
  const light = growthChartSvg(pts, 'light');
  assert.equal(light, growthChartSvg(pts, 'light'));
  assert.match(light, /#257de0/);
  assert.match(growthChartSvg(pts, 'dark'), /#338ced/);
  for (const s of ['Source', 'Tests', 'Docs + config', '718 lines', '+335% since 1 month ago', '1 week ago<']) assert.ok(light.includes(s), s);
  assert.doesNotMatch(light, /1234567/, 'commit suffix is dropped from axis labels');
  assert.doesNotMatch(light, /NaN|undefined/);
  assert.doesNotMatch(sparklineSvg([5], 'light'), /NaN/);
  assert.match(light, /^<svg[^>]+width="720" height="220"/);
});

test('area chart stacks the categories so the top edge is the total', () => {
  const pts = [
    { label: '1 month ago', totals: { source: 1000, tests: 500, docs: 300, config: 100, total: 1900 } },
    { label: 'now', totals: { source: 2000, tests: 800, docs: 400, config: 200, total: 3400 } },
  ];
  const svg = growthChartSvg(pts, 'light', { kind: 'area' });
  assert.equal(svg, growthChartSvg(pts, 'light', { kind: 'area' }));
  assert.doesNotMatch(svg, /NaN|undefined/);
  const polys = [...svg.matchAll(/<polygon points="([^"]+)" fill="(#[0-9a-f]+)"/g)];
  assert.deepEqual(polys.map((m) => m[2]), ['#257de0', '#f47230', '#00b894'], 'one band per category, bottom up');
  // The top band's upper edge sits where the total is: 3400 on a 0-4000 axis.
  const yOf = (v) => 34 + (1 - v / 4000) * (220 - 34 - 28);
  const topEdge = polys[2][1].split(' ')[1].split(',').map(Number);
  assert.equal(topEdge[1], Math.round(yOf(3400) * 10) / 10);
  // 2px gaps in the page color between bands, none above the total.
  assert.equal([...svg.matchAll(/stroke="#ffffff" stroke-width="2"/g)].length, 2);
  assert.match(growthChartSvg(pts, 'dark', { kind: 'area' }), /stroke="#0d1117" stroke-width="2"/);
  // Every band is tall enough, so labels at the right end replace the legend.
  for (const s of ['Source <tspan', 'Tests <tspan', 'Docs + config <tspan']) assert.ok(svg.includes(s), s);
  assert.doesNotMatch(svg, /<rect x="44" y="6"/, 'no legend');
});

test('area chart keeps the legend when a band is too thin to label', () => {
  const pts = [
    { label: 'a', totals: { source: 5000, tests: 10, docs: 400, config: 100, total: 5510 } },
    { label: 'b', totals: { source: 6000, tests: 20, docs: 500, config: 100, total: 6620 } },
  ];
  const svg = growthChartSvg(pts, 'light', { kind: 'area' });
  assert.match(svg, /<rect x="44" y="6"/, 'legend is drawn');
  assert.doesNotMatch(svg, /Tests <tspan/);
  // A band with no lines at all doesn't need a label, so it doesn't force the legend.
  const noTests = pts.map((p) => ({ ...p, totals: { ...p.totals, tests: 0, source: p.totals.source / 2 } }));
  assert.doesNotMatch(growthChartSvg(noTests, 'light', { kind: 'area' }), /<rect x="44" y="6"/);
  assert.doesNotMatch(growthChartSvg([pts[0]], 'light', { kind: 'area' }), /NaN/);
});

test('readme --chart area and readme.chart write the stacked chart', async () => {
  const r = new FixtureRepo();
  try {
    r.commit(T0, { 'README.md': '# Demo\n', 'src/a.ts': lines(100), 'test/a.test.ts': lines(60) });
    r.commit(T0 + 7 * DAY, { 'src/b.ts': lines(80) });
    const res = await run(['readme', '--by', 'week', '--chart', 'area'], r.dir);
    assert.equal(res.code, 0, res.stderr);
    assert.match(readFileSync(join(r.dir, '.codegrowth', 'growth-light.svg'), 'utf8'), /<polygon /);
    assert.equal((await run(['readme', '--by', 'week', '--check'], r.dir)).code, 1, 'line is still the default');
    writeFileSync(join(r.dir, '.codegrowth.json'), JSON.stringify({ readme: { chart: 'area' } }));
    assert.equal((await run(['readme', '--by', 'week', '--check'], r.dir)).code, 0);
    await assert.rejects(run(['readme', '--chart', 'pie'], r.dir), /--chart must be line or area/);
  } finally { r.cleanup(); }
});

test('readme --check ignores aging labels but still catches changed counts', async (t) => {
  const r = new FixtureRepo();
  try {
    let now = T0 + DAY;
    t.mock.method(Date, 'now', () => now * 1000);
    r.commit(T0, { 'README.md': '# Demo\n', 'src/a.js': lines(100) });
    r.commit(now, { 'src/a.js': lines(500) });
    const args = ['readme', '--by', 'ago'];
    assert.equal((await run(args, r.dir)).code, 0);

    now += DAY;
    const check = await run([...args, '--check'], r.dir);
    assert.equal(check.code, 0, check.stdout);
    const md = readFileSync(join(r.dir, 'README.md'), 'utf8');
    assert.match(md, /Code grew .*since 2026-01-05/);
    assert.match(md, /\| 2026-01-06 \|/);
    for (const theme of ['light', 'dark']) {
      const svg = readFileSync(join(r.dir, '.codegrowth', `growth-${theme}.svg`), 'utf8');
      assert.match(svg, /2026-01-05/);
      assert.doesNotMatch(svg, /days? ago/);
    }
    assert.match((await run(['snapshot', '--by', 'ago'], r.dir)).stdout, /2 days ago/);

    r.commit(now, { 'src/a.js': lines(600) });
    assert.equal((await run([...args, '--check'], r.dir)).code, 1);
  } finally { r.cleanup(); }
});

test('README dates distinguish commits on the same day without changing snapshot or tag labels', () => {
  const r = new FixtureRepo();
  try {
    const snap = fakeSnap(2, 'commit');
    for (const [i, p] of snap.points.entries()) {
      p.time = T0 + i * 3600;
      p.date = '2026-01-05';
      p.label = i ? 'now' : '1 hour ago';
    }
    const { file } = writeReadme(r.dir, snap, DEFAULT_CONFIG, { svg: false });
    const md = readFileSync(file, 'utf8');
    assert.match(md, /2026-01-05 12:00/);
    assert.match(md, /2026-01-05 13:00/);
    assert.deepEqual(snap.points.map((p) => p.label), ['1 hour ago', 'now']);

    snap.by = 'tag';
    snap.points[0].label = 'v1.0.0';
    snap.points[1].label = 'HEAD';
    writeReadme(r.dir, snap, DEFAULT_CONFIG, { svg: false });
    assert.match(readFileSync(file, 'utf8'), /\| v1\.0\.0 \|/);
  } finally { r.cleanup(); }
});

test('readme command writes the block and svgs, and is idempotent', async () => {
  const r = new FixtureRepo();
  try {
    r.commit(T0, { 'Readme.md': '# Demo\n', 'src/a.ts': lines(100) });
    r.commit(T0 + 7 * DAY, { 'src/b.ts': lines(80), 'src/b.test.ts': lines(40) });
    r.commit(T0 + 14 * DAY, { 'src/c.ts': lines(60) });
    const first = await run(['readme', '--by', 'week'], r.dir);
    assert.equal(first.code, 0, first.stderr);
    assert.match(first.stdout, /updated Readme\.md/);
    const md = readFileSync(join(r.dir, 'Readme.md'), 'utf8');
    assert.ok(md.startsWith('# Demo\n\n' + START));
    assert.ok(existsSync(join(r.dir, '.codegrowth', 'growth-light.svg')));
    assert.ok(existsSync(join(r.dir, '.codegrowth', 'growth-dark.svg')));
    assert.equal((await run(['readme', '--check', '--by', 'week'], r.dir)).code, 0);

    // Committing the block must not change the numbers it reports.
    r.commit(T0 + 14 * DAY + 60, {}, 'add block');
    const again = await run(['readme', '--by', 'week'], r.dir);
    assert.match(again.stdout, /already up to date/, again.stdout);

    writeFileSync(join(r.dir, 'Readme.md'), md.replace(/source \S+/, 'source 0'));
    assert.equal((await run(['readme', '--check', '--by', 'week'], r.dir)).code, 1);
  } finally { r.cleanup(); }
});

test('readme --file targets another markdown file and --no-svg skips images', async () => {
  const r = new FixtureRepo();
  try {
    r.commit(T0, { 'docs/STATS.md': '# Stats\n', 'a.py': lines(10) });
    r.commit(T0 + 7 * DAY, { 'b.py': lines(10) });
    const res = await run(['readme', '--file', 'docs/STATS.md', '--no-svg'], r.dir);
    assert.equal(res.code, 0, res.stderr);
    const md = readFileSync(join(r.dir, 'docs', 'STATS.md'), 'utf8');
    assert.match(md, /codegrowth:start/);
    assert.doesNotMatch(md, /<picture>/);
    assert.ok(!existsSync(join(r.dir, '.codegrowth')));
    const escaped = join(r.dir, '..', 'escaped-codegrowth-test.md');
    await assert.rejects(() => run(['readme', '--file', '../escaped-codegrowth-test.md', '--no-svg'], r.dir), /--file must be a relative path inside the repository/);
    assert.ok(!existsSync(escaped));
  } finally { r.cleanup(); }
});

test('svg paths are relative to the markdown file', async () => {
  const r = new FixtureRepo();
  try {
    r.commit(T0, { 'docs/STATS.md': '# Stats\n', 'a.py': lines(10) });
    r.commit(T0 + 7 * DAY, { 'b.py': lines(10) });
    await run(['readme', '--file', 'docs/STATS.md'], r.dir);
    assert.match(readFileSync(join(r.dir, 'docs', 'STATS.md'), 'utf8'), /\]\(\.\.\/\.codegrowth\/growth-light\.svg#gh-light-mode-only\)/);
  } finally { r.cleanup(); }
});

test('readme refuses symlinked output paths that resolve outside the repo', async () => {
  const { mkdtempSync, rmSync, symlinkSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const r = new FixtureRepo();
  const outside = mkdtempSync(join(tmpdir(), 'codegrowth-outside-'));
  try {
    r.commit(T0, { 'README.md': '# Demo\n', 'a.py': lines(10) });
    r.commit(T0 + 7 * DAY, { 'b.py': lines(10) });
    symlinkSync(outside, join(r.dir, 'out-link'), process.platform === 'win32' ? 'junction' : 'dir');
    writeFileSync(join(r.dir, '.codegrowth.json'), JSON.stringify({ readme: { svgDir: 'out-link' } }));
    await assert.rejects(() => run(['readme'], r.dir), /"readme\.svgDir" must stay inside the repository/);
    assert.ok(!existsSync(join(outside, 'growth-light.svg')));
    await assert.rejects(() => run(['readme', '--file', 'out-link/README.md', '--no-svg'], r.dir), /--file must stay inside the repository/);
    assert.ok(!existsSync(join(outside, 'README.md')));
  } finally {
    r.cleanup();
    rmSync(outside, { recursive: true, force: true });
  }
});

test('readme --file rejects absolute and Windows paths and leaves README untouched', async () => {
  const r = new FixtureRepo();
  try {
    r.commit(T0, { 'README.md': '# Demo\n', 'a.py': lines(10) });
    r.commit(T0 + 7 * DAY, { 'b.py': lines(10) });
    const before = readFileSync(join(r.dir, 'README.md'), 'utf8');
    for (const bad of ['../x.md', '/tmp/x.md', 'C:\\x.md']) {
      await assert.rejects(run(['readme', '--file', bad], r.dir), /--file must be a relative path inside the repository/);
    }
    assert.equal(readFileSync(join(r.dir, 'README.md'), 'utf8'), before);
    assert.ok(!existsSync(join(r.dir, '..', 'x.md')));
  } finally { r.cleanup(); }
});

test('dependency history is shown separately from the category chart', () => {
  const snap = { by: 'week', points: [
    { label: 'first', deps: 2, totals: { source: 1, tests: 0, docs: 0, total: 1 } },
    { label: 'last', deps: 8, totals: { source: 1, tests: 0, docs: 0, total: 1 } },
  ] };
  assert.ok(renderBlock(snap).includes('8 (+6 since first)'));
});
