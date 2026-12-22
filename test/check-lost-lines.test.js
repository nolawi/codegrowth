import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FixtureRepo, T0, DAY } from './fixture.js';
import { findLostLines } from '../scripts/check-lost-lines.js';

// Repo tagged v0.1.0, then a branch adds a line to src/a.js.
function repoWithBranch(conflict = true) {
  const r = new FixtureRepo();
  r.commit(T0, { 'src/a.js': 'const a = 1;\n' }, 'base').tag('v0.1.0');
  r.git('checkout', '-q', '-b', 'feature');
  r.commit(T0 + DAY, { 'src/a.js': 'const a = 1;\nconst feature = true;\n' }, 'feature line');
  r.git('checkout', '-q', 'main');
  r.commit(T0 + 2 * DAY, conflict ? { 'src/a.js': 'const a = 1;\nconst main = true;\n' } : { 'src/b.js': 'const b = 2;\n' }, 'main work');
  return r;
}

test('lost lines: a merge that drops a branch line is reported', () => {
  const r = repoWithBranch();
  try {
    r.git('merge', '-q', '--no-edit', '-X', 'ours', 'feature');
    // -X ours keeps main's src/a.js, silently dropping the feature line.
    const lost = findLostLines(r.dir, 'v0.1.0');
    assert.equal(lost.length, 1);
    assert.equal(lost[0].path, 'src/a.js');
    assert.equal(lost[0].line, 'const feature = true;');
    assert.match(lost[0].merge, /^[0-9a-f]{40}$/);
  } finally { r.cleanup(); }
});

test('lost lines: a clean merge passes', () => {
  const r = repoWithBranch(false);
  try {
    r.git('merge', '-q', '--no-edit', 'feature');
    assert.deepEqual(findLostLines(r.dir, 'v0.1.0'), []);
  } finally { r.cleanup(); }
});

test('lost lines: a line deleted later on purpose is not reported', () => {
  const r = repoWithBranch(false);
  try {
    r.git('merge', '-q', '--no-edit', 'feature');
    r.commit(T0 + 3 * DAY, { 'src/a.js': 'const a = 1;\n' }, 'remove feature line on purpose');
    assert.deepEqual(findLostLines(r.dir, 'v0.1.0'), []);
  } finally { r.cleanup(); }
});

test('lost lines: CHANGELOG.md is out of scope', () => {
  const r = new FixtureRepo();
  try {
    r.commit(T0, { 'CHANGELOG.md': '# Changelog\n' }, 'base').tag('v0.1.0');
    r.git('checkout', '-q', '-b', 'feature');
    r.commit(T0 + DAY, { 'CHANGELOG.md': '# Changelog\n- entry\n' }, 'changelog entry');
    r.git('checkout', '-q', 'main');
    r.commit(T0 + 2 * DAY, { 'src/b.js': 'const b = 2;\n' }, 'main work');
    r.git('merge', '-q', '--no-edit', '-X', 'ours', 'feature');
    assert.deepEqual(findLostLines(r.dir, 'v0.1.0'), []);
  } finally { r.cleanup(); }
});
