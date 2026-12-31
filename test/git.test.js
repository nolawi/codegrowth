import { tryGit } from '../src/git.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSemver, compareSemver } from '../src/git.js';

test('parseSemver parses standard, two-part, prerelease and prefixed tags', () => {
  assert.deepEqual(parseSemver('v1.2.3'), [1, 2, 3, null]);
  assert.deepEqual(parseSemver('1.2'), [1, 2, 0, null]);
  assert.deepEqual(parseSemver('v6.0.0-alpha.3'), [6, 0, 0, 'alpha.3']);
  assert.deepEqual(parseSemver('release-2.1.0'), [2, 1, 0, null]);
  assert.deepEqual(parseSemver('pkg@1.4.0'), [1, 4, 0, null]);
  assert.deepEqual(parseSemver('pkg@1.4.0-rc.1'), [1, 4, 0, 'rc.1']);
});

test('parseSemver returns null for non-version tags', () => {
  for (const tag of ['stable', 'latest', 'v1', 'nightly', '']) {
    assert.equal(parseSemver(tag), null, `expected null for ${JSON.stringify(tag)}`);
  }
});

test('compareSemver orders versions numerically and places releases after prereleases', () => {
  assert.ok(compareSemver(parseSemver('1.10.0'), parseSemver('1.9.0')) > 0);
  assert.ok(compareSemver(parseSemver('1.9.0'), parseSemver('1.10.0')) < 0);

  assert.ok(compareSemver(parseSemver('2.0.0'), parseSemver('2.0.0-rc.1')) > 0);
  assert.ok(compareSemver(parseSemver('2.0.0-rc.1'), parseSemver('2.0.0')) < 0);

  assert.ok(compareSemver(parseSemver('1.0.0-beta.10'), parseSemver('1.0.0-beta.2')) > 0);
  assert.ok(compareSemver(parseSemver('1.0.0-beta.2'), parseSemver('1.0.0-beta.10')) < 0);

  assert.equal(compareSemver(parseSemver('v1.2.3'), parseSemver('1.2.3')), 0);
  assert.equal(compareSemver(parseSemver('1.0.0-alpha.1'), parseSemver('v1.0.0-alpha.1')), 0);
});

test('tryGit returns buffers for success and failure outside a repository', () => {
  const ok = tryGit(['--version'], process.cwd());
  assert.equal(ok.ok, true);
  assert.ok(Buffer.isBuffer(ok.stdout));
  assert.equal(tryGit(['not-a-real-git-command'], process.cwd()).ok, false);
  const dir = mkdtempSync(join(tmpdir(), 'codegrowth-not-git-'));
  try { assert.equal(tryGit(['rev-parse', '--is-inside-work-tree'], dir).ok, false); }
  finally { rmSync(dir, { recursive: true, force: true }); }
});
