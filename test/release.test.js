import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { releaseNotes, checkVersions } from '../scripts/release-notes.js';
import { bumpVersion } from '../scripts/bump-version.js';

const CL = `# Changelog

## [Unreleased]

- next thing

## [0.2.0] - 2027-01-02

### Added

- feature

## [0.1.0] - 2026-12-08

First release.

[Unreleased]: https://example.com
`;

test('release notes are the CHANGELOG section for the version', () => {
  assert.equal(releaseNotes(CL, '0.2.0'), '### Added\n\n- feature');
  assert.equal(releaseNotes(CL, '0.1.0'), 'First release.');
  assert.equal(releaseNotes(CL, '9.9.9'), null);
});

test('the current version has a CHANGELOG section and matching manifests', () => {
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.deepEqual(checkVersions(version), []);
  assert.ok(releaseNotes(readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8'), version));
  assert.deepEqual(checkVersions('0.0.0-not-this').length, 6); // package.json, both plugin.json files, docs/index.html twice, the usage pin
});

for (const [name, pkg, plugin, changelog, error] of [
  ['package version mismatch', '0.1.0', '0.2.0', CL, 'package.json has version 0.1.0, tag is 0.2.0'],
  ['plugin version mismatch', '0.2.0', '0.1.0', CL, '.claude-plugin/plugin.json has version 0.1.0, tag is 0.2.0'],
  ['missing changelog section', '0.2.0', '0.2.0', '# Changelog\n', 'CHANGELOG.md has no "## [0.2.0]" section'],
]) {
  test(`release command rejects ${name}`, (t) => {
    const root = mkdtempSync(join(tmpdir(), 'codegrowth-release-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    mkdirSync(join(root, 'scripts'));
    mkdirSync(join(root, '.claude-plugin'));
    const script = join(root, 'scripts/release-notes.js');
    copyFileSync(new URL('../scripts/release-notes.js', import.meta.url), script);
    writeFileSync(join(root, 'package.json'), JSON.stringify({ type: 'module', version: pkg }));
    writeFileSync(join(root, '.claude-plugin/plugin.json'), JSON.stringify({ version: plugin }));
    writeFileSync(join(root, 'CHANGELOG.md'), changelog);

    const result = spawnSync(process.execPath, ['scripts/release-notes.js', 'v0.2.0'], { cwd: root, encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.equal(result.stderr.trim(), `release: ${error}`);
  });
}

// A throwaway repo with the version in every place bump/checkVersions know.
function versionFixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'codegrowth-bump-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const write = (path, text) => {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  write('package.json', '{\n  "name": "codegrowth",\n  "version": "0.4.0"\n}\n');
  write('.claude-plugin/plugin.json', '{ "version": "0.4.0" }\n');
  write('.claude-plugin/marketplace.json', '{ "name": "codegrowth", "plugins": [{ "name": "codegrowth" }] }\n');
  write('directory-plugin/.claude-plugin/plugin.json', '{ "version": "0.4.0" }\n');
  write('docs/usage.md', 'Pin it: `nolawi/codegrowth@v0.4.0` instead of `@main`.\n');
  write('docs/index.html', '"softwareVersion": "0.4.0"\ncodegrowth 0.4.0 · MIT license\n');
  write('CHANGELOG.md', `# Changelog\n\n## [Unreleased]\n\n- next thing\n\n## [0.4.0] - 2026-12-19\n\n- shipped\n\n[Unreleased]: https://github.com/nolawi/codegrowth/compare/v0.4.0...HEAD\n[0.4.0]: https://github.com/nolawi/codegrowth/compare/v0.3.0...v0.4.0\n`);
  return { root, read: (path) => readFileSync(join(root, path), 'utf8'), write };
}

test('checkVersions also covers docs/index.html and the usage pin', (t) => {
  const { root, write } = versionFixture(t);
  assert.deepEqual(checkVersions('0.4.0', root), []);
  write('docs/index.html', '"softwareVersion": "0.3.0"\ncodegrowth 0.4.0 · MIT license\n');
  write('docs/usage.md', 'Pin it: `nolawi/codegrowth@v0.3.0`.\n');
  assert.deepEqual(checkVersions('0.4.0', root), [
    'docs/index.html has version 0.3.0, tag is 0.4.0 (run npm run demo)',
    'docs/usage.md pins nolawi/codegrowth@v0.3.0, tag is 0.4.0',
  ]);
});

test('bump sets the version everywhere except frozen directory-plugin', (t) => {
  const { root, read } = versionFixture(t);
  let demos = 0;
  const changed = bumpVersion('0.5.0', { root, today: '2027-01-02', runDemo: () => { demos += 1; } });
  assert.equal(demos, 1); // docs/index.html is rebuilt, not edited by hand
  assert.ok(!changed.some((p) => p.startsWith('directory-plugin/')));
  assert.match(read('package.json'), /"version": "0.5.0"/);
  assert.match(read('.claude-plugin/plugin.json'), /"version": "0.5.0"/);
  assert.match(read('directory-plugin/.claude-plugin/plugin.json'), /"version": "0.4.0"/);
  assert.match(read('docs/usage.md'), /nolawi\/codegrowth@v0.5.0/);
  const changelog = read('CHANGELOG.md');
  assert.match(changelog, /## \[Unreleased\]\n\n## \[0.5.0\] - 2027-01-02\n\n- next thing/);
  assert.match(changelog, /\[Unreleased\]: https:\/\/github.com\/nolawi\/codegrowth\/compare\/v0.5.0\.\.\.HEAD/);
  assert.match(changelog, /\[0.5.0\]: https:\/\/github.com\/nolawi\/codegrowth\/compare\/v0.4.0\.\.\.v0.5.0/);
});

test('bump --directory also bumps directory-plugin, and a marketplace version if one appears', (t) => {
  const { root, read, write } = versionFixture(t);
  write('.claude-plugin/marketplace.json', '{ "plugins": [{ "name": "codegrowth", "version": "0.4.0" }] }\n');
  bumpVersion('0.5.0', { root, directory: true, today: '2027-01-02', runDemo: () => {} });
  assert.match(read('directory-plugin/.claude-plugin/plugin.json'), /"version": "0.5.0"/);
  assert.match(read('.claude-plugin/marketplace.json'), /"version": "0.5.0"/);
});

test('bump refuses a bad version or a changelog it cannot rename, writing nothing', (t) => {
  const { root, read, write } = versionFixture(t);
  assert.throws(() => bumpVersion('0.5', { root, runDemo: () => {} }), /x\.y\.z/);
  assert.throws(() => bumpVersion('0.4.0', { root, runDemo: () => {} }), /already has/);
  write('CHANGELOG.md', '# Changelog\n');
  assert.throws(() => bumpVersion('0.5.0', { root, runDemo: () => {} }), /no ## \[Unreleased\]/);
  assert.match(read('package.json'), /"version": "0.4.0"/); // untouched
});
