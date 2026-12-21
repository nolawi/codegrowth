import { test } from 'node:test';
import assert from 'node:assert/strict';
import { churnByPeriod, churnBars } from '../src/churn.js';
import { DEFAULT_CONFIG } from '../src/config.js';
import { FixtureRepo, T0, DAY } from './fixture.js';
import { run } from './helpers.js';

test('churn counts edits even when net size stays flat', async () => {
  const r = new FixtureRepo();
  try {
    r.commit(T0, { 'a.js': 'first\nsecond\n' });
    const a = r.git('rev-parse', 'HEAD').trim();
    r.commit(T0 + DAY, { 'a.js': 'third\nfourth\n' });
    const b = r.git('rev-parse', 'HEAD').trim();
    const periods = churnByPeriod(r.dir, [{ label: 'a', commit: a }, { label: 'b', commit: b }], DEFAULT_CONFIG);
    assert.deepEqual(periods, [{ from: 'a', to: 'b', added: 2, removed: 2 }]);
    assert.match(churnBars(periods), /-2 \| \+2/);
    const result = await run(['snapshot', '--by', 'commit', '--churn', '--json'], r.dir);
    assert.equal(JSON.parse(result.stdout).churn.at(-1).removed, 2);
  } finally { r.cleanup(); }
});
