import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkFolder } from '../scripts/check-plugin-folder.js';
import { changelogWarning } from '../scripts/check-changelog.js';

const f = (path, extra = {}) => ({ path, mode: '100644', size: 100, text: 'hello', ...extra });

test('plugin folder check: a normal repo passes', () => {
  assert.deepEqual(checkFolder([f('README.md'), f('src/a.js'), f('docs/anim.gif', { size: 900 * 1024, text: false })]), []);
});

test('plugin folder check: flags what the directory blocks or holds', () => {
  const problems = checkFolder([
    f('.DS_Store'), f('docs/__MACOSX/x'), f('link', { mode: '120000' }), f('vendor/lib', { mode: '160000' }),
    f('con.md'), f('bad:name.txt'), f('a/README.md'), f('a/readme.md'),
    f('big.json', { size: 300 * 1024 }), f('huge.png', { size: 6 * 1024 * 1024, text: false }),
    f('tool.zip', { text: false }), f('model.bin', { text: 'version https://git-lfs.github.com/spec/v1\noid sha256:abc' }),
  ]);
  for (const want of ['.DS_Store: system file', '__MACOSX/x: system file', 'link: symbolic link', 'vendor/lib: git submodule',
    'con.md: name isn', 'bad:name.txt: name isn', 'differ only by capitalization', 'big.json: 300 KiB', 'huge.png: over 5 MiB',
    'tool.zip: binary file', 'model.bin: Git LFS pointer']) {
    assert.ok(problems.some((p) => p.includes(want)), `expected "${want}" in:\n${problems.join('\n')}`);
  }
  assert.match(checkFolder(Array.from({ length: 513 }, (_, i) => f(`f${i}.md`)))[0], /513 files/);
});

test('changelog check: warns only when shipped files change without CHANGELOG.md', () => {
  assert.match(changelogWarning(['src/cli.js', 'test/cli.test.js']), /changes 1 shipped file \(src\/cli\.js\)/);
  assert.equal(changelogWarning(['src/cli.js', 'CHANGELOG.md']), null);
  assert.equal(changelogWarning(['README.md', 'test/x.test.js', '.github/workflows/ci.yml']), null);
  assert.match(changelogWarning(['skills/a/SKILL.md', 'hooks/hooks.json', '.claude-plugin/plugin.json', 'cli/codegrowth.js']), /4 shipped files .*, \.\.\.\)/);
});
