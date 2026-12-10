import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run } from './helpers.js';

test('both help forms show only the requested command and common options', async () => {
  const direct = await run(['help', 'prune']);
  const flag = await run(['prune', '--help']);
  assert.equal(direct.code, 0);
  assert.deepEqual(flag, direct);
  assert.match(direct.stdout, /^Usage: codegrowth prune/);
  assert.match(direct.stdout, /--limit/);
  assert.match(direct.stdout, /--cwd/);
  assert.doesNotMatch(direct.stdout, /--threshold|Measure code size/);
});

test('command help retains positional arguments and wrapped descriptions', async () => {
  const diff = await run(['diff', '-h']);
  assert.match(diff.stdout, /^Usage: codegrowth diff <base> \[<head>\] \[options\]/);
  assert.match(diff.stdout, /flag growth at or above this/);
  const prune = await run(['prune', '-h']);
  assert.match(prune.stdout, /biggest recent additions/);
});

test('bare help aliases and unknown help topics keep the full output', async () => {
  const full = await run(['help']);
  assert.match(full.stdout, /--threshold/);
  for (const args of [[], ['--help'], ['-h'], ['help', 'bogus']]) {
    assert.deepEqual(await run(args), full);
  }
});
