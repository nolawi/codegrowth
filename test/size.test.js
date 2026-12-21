import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sourceSizes } from '../src/size.js';

test('rank source files and distinguish doubled files from new files', () => {
  const files = (entries) => new Map(entries.map(([path, lines, category = 'source']) => [path, { lines, category }]));
  const snap = { points: [
    { fileLines: files([['old.js', 10], ['stable.js', 50]]) },
    { fileLines: files([['old.js', 20], ['stable.js', 55], ['new.js', 30], ['test.js', 100, 'tests']]) },
  ] };
  const sizes = sourceSizes(snap, 2);
  assert.deepEqual(sizes.largest.map((f) => f.path), ['stable.js', 'new.js']);
  assert.deepEqual(sizes.doubled.map((f) => f.path), ['old.js']);
  assert.deepEqual(sourceSizes(null), { largest: [], doubled: [] });
});
