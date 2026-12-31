import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FixtureRepo, lines, T0, DAY } from './fixture.js';
import { run } from './helpers.js';

test('diff reports per-category growth between two commits', async () => {
  const r = new FixtureRepo();
  try {
    r.commit(T0, { 'src/a.ts': lines(100), 'README.md': lines(5), 'package.json': '{"dependencies":{"a":"1"}}\n' });
    const base = r.git('rev-parse', 'HEAD').trim();
    r.commit(T0 + DAY, {
      'src/a.ts': lines(80),
      'src/b.ts': lines(300),
      'src/b.test.ts': lines(120),
      'yarn.lock': lines(9000),
      'package.json': '{"dependencies":{"a":"1","b":"1","c":"1"}}\n',
    });
    const j = JSON.parse((await run(['diff', base, '--json', '--threshold', '300'], r.dir)).stdout);
    assert.deepEqual(j.delta, { source: 280, tests: 120, docs: 0, config: 0, total: 400 });
    assert.equal(j.added, 420);
    assert.equal(j.removed, 20);
    assert.equal(j.depsBefore, 1);
    assert.equal(j.depsAfter, 3);
    assert.deepEqual(j.depsAdded, ['b', 'c']);
    assert.deepEqual(j.depsRemoved, []);
    assert.equal(j.over, true);
    assert.deepEqual(j.files.map((f) => [f.path, f.delta]), [['src/b.ts', 300], ['src/b.test.ts', 120], ['src/a.ts', -20]]);

    const md = (await run(['diff', base, 'HEAD', '--markdown', '--threshold', '300'], r.dir)).stdout;
    assert.ok(md.startsWith('<!-- codegrowth:pr -->\n**codegrowth:** this PR grows the code by **+400 lines**'));
    assert.match(md, /\| Change \| \+280 \| \+120 \| ±0 \| ±0 \| \+400 \|/);
    assert.match(md, /Biggest additions: `src\/b\.ts` \+300 \(new\)/);
    assert.match(md, /Dependencies: 1 → 3\. Added: `b`, `c`\./);
    assert.ok(md.split('\n').length <= 15, 'comment stays short');

    assert.equal((await run(['diff', base, '--fail', '--threshold', '300'], r.dir)).code, 1);
    assert.equal((await run(['diff', base, '--fail', '--threshold', '1000'], r.dir)).code, 0);
    const text = (await run(['diff', base], r.dir)).stdout;
    assert.match(text, /\+420 \/ -20 lines in 3 files/);
    assert.match(text, /Dependencies: 1 → 3\. Added: b, c\./);
    await assert.rejects(run(['diff'], r.dir), /usage: codegrowth diff/);
  } finally { r.cleanup(); }
});

test('diff names removed dependencies and ignores moves between manifests', async () => {
  const r = new FixtureRepo();
  try {
    r.commit(T0, {
      'package.json': '{"dependencies":{"a":"1","moment":"1"}}\n',
      'packages/web/package.json': '{"dependencies":{"react":"1"}}\n',
    });
    const base = r.git('rev-parse', 'HEAD').trim();
    r.commit(T0 + DAY, {
      // moment removed, zod added; react moves to the root manifest, which
      // is neither an addition nor a removal.
      'package.json': '{"dependencies":{"a":"1","zod":"1","react":"1"}}\n',
      'packages/web/package.json': '{"dependencies":{}}\n',
    });
    const j = JSON.parse((await run(['diff', base, '--json'], r.dir)).stdout);
    assert.deepEqual(j.depsAdded, ['zod']);
    assert.deepEqual(j.depsRemoved, ['moment']);
    const md = (await run(['diff', base, '--markdown'], r.dir)).stdout;
    assert.match(md, /Dependencies: 3 → 3\. Added: `zod`\. Removed: `moment`\./);
  } finally { r.cleanup(); }
});

test('diff prefixes dependency names when the repo has several ecosystems', async () => {
  const r = new FixtureRepo();
  try {
    r.commit(T0, { 'package.json': '{"dependencies":{"a":"1"}}\n', 'go.mod': 'module x\n' });
    const base = r.git('rev-parse', 'HEAD').trim();
    r.commit(T0 + DAY, {
      'package.json': '{"dependencies":{"a":"1","zod":"1"}}\n',
      'go.mod': 'module x\nrequire github.com/pkg/errors v0.9.1\n',
    });
    const j = JSON.parse((await run(['diff', base, '--json'], r.dir)).stdout);
    assert.deepEqual(j.depsAdded, ['go:github.com/pkg/errors', 'npm:zod']);
  } finally { r.cleanup(); }
});
