import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig, DEFAULT_CONFIG, merge } from '../src/config.js';
import { parseArgs } from '../src/cli.js';
import { run } from './helpers.js';

function tmp() {
  return mkdtempSync(join(tmpdir(), 'codegrowth-cfg-'));
}

test('defaults when there is no config file', () => {
  const dir = tmp();
  try {
    assert.deepEqual(loadConfig(dir), merge(DEFAULT_CONFIG, {}));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('user config is deep-merged over defaults', () => {
  const dir = tmp();
  try {
    writeFileSync(join(dir, '.codegrowth.json'), JSON.stringify({
      $schema: 'ignored', points: 6, ignore: ['fixtures/'], alerts: { maxGrowthPct: 10 },
    }));
    const c = loadConfig(dir);
    assert.equal(c.points, 6);
    assert.deepEqual(c.ignore, ['fixtures/']);
    assert.equal(c.alerts.maxGrowthPct, 10);
    assert.equal(c.alerts.minLines, DEFAULT_CONFIG.alerts.minLines);
    assert.equal(c.$schema, undefined);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('invalid config is reported clearly', () => {
  const dir = tmp();
  const load = (config) => {
    writeFileSync(join(dir, '.codegrowth.json'), typeof config === 'string' ? config : JSON.stringify(config));
    return loadConfig(dir);
  };
  try {
    for (const [config, message] of [
      [{ by: 'year', categories: { vendor: [] } }, /"by" must be one of[\s\S]*unknown category "vendor"/],
      [{ alerts: { disable: ['nope'] } }, /unknown alert "nope" in "alerts.disable"/],
      [{ compareTo: 'tag' }, /"compareTo" must be "previous" or "last-release"/],
      [{ session: { maxPct: 150 } }, /"session.maxPct" must be a number from 0 to 100/],
      [{ session: { enabled: 'no' } }, /"session\.enabled" must be true or false/],
      [{ session: { maxLines: 'lots' } }, /"session\.maxLines" must be a whole number of 1 or more/],
      [{ session: { minRepoLines: -1 } }, /"session\.minRepoLines" must be a whole number of 0 or more/],
      [{ session: { minRepoLines: 2.5 } }, /"session\.minRepoLines" must be a whole number of 0 or more/],
      [{ session: { minRepoLines: '1000' } }, /"session\.minRepoLines" must be a whole number of 0 or more/],
      [{ readme: { chart: 'pie' } }, /"readme.chart" must be "line" or "area"/],
      [{ readme: { rows: -3 } }, /"readme\.rows" must be a whole number of 1 or more/],
      [{ readme: { sparkline: 'yes' } }, /"readme\.sparkline" must be true or false/],
      [{ readme: { alerts: 1 } }, /"readme\.alerts" must be true or false/],
      [{ ai: { track: 'yes', days: 0 } }, /"ai.track" must be true or false[\s\S]*"ai.days" must be a whole number from 1 to 365/],
      [{ maxFileBytes: 0 }, /"maxFileBytes" must be a positive number/],
      [{ ignore: ['dist/', 42] }, /"ignore" entries must be strings/],
      [{ categories: { source: [1] } }, /"categories\.source" entries must be strings/],
      [{ readme: { file: '../README.md' } }, /"readme\.file" must be a relative path inside the repository/],
      [{ readme: { svgDir: '../x' } }, /"readme\.svgDir" must be a relative path inside the repository/],
      [{ readme: { svgDir: '/tmp/x' } }, /"readme\.svgDir" must be a relative path inside the repository/],
      [{ readme: { svgDir: '' } }, /"readme\.svgDir" must be a relative path inside the repository/],
      [{ readme: { file: 'C:\\x.md' } }, /"readme\.file" must be a relative path inside the repository/],
      [{ poinst: 10 }, /unknown option "poinst" \(did you mean "points"\?\)/],
      [{ completelyBogusKey: true }, /unknown option "completelyBogusKey"/],
      ['{ nope', /could not read/],
    ]) {
      assert.throws(() => load(config), message, JSON.stringify(config));
    }
    assert.deepEqual(load({ alerts: { disable: ['deps-jump'] } }).alerts.disable, ['deps-jump']);
    assert.equal(load({ readme: { chart: 'area' } }).readme.chart, 'area');
    assert.equal(load({ readme: { svgDir: 'docs/charts', file: 'docs/README.md' } }).readme.svgDir, 'docs/charts');
    assert.equal(load({ readme: { svgDir: 'docs/charts', file: 'docs/README.md' } }).readme.file, 'docs/README.md');
    assert.equal(load({ session: { minRepoLines: 1000 } }).session.minRepoLines, 1000);
    assert.equal(DEFAULT_CONFIG.session.minRepoLines, 0, 'off by default');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('codegrowth config fails and reports all config problems together', async () => {
  const dir = tmp();
  try {
    writeFileSync(join(dir, '.codegrowth.json'), JSON.stringify({
      poinst: 10,
      session: { maxLines: 'lots', enabled: 'no' },
      readme: { rows: -3 },
    }));
    await assert.rejects(
      () => run(['config'], dir),
      (err) => {
        assert.match(err.message, /unknown option "poinst"/);
        assert.match(err.message, /"session\.enabled" must be true or false/);
        assert.match(err.message, /"session\.maxLines" must be a whole number of 1 or more/);
        assert.match(err.message, /"readme\.rows" must be a whole number of 1 or more/);
        return true;
      },
    );
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('init writes a starter config that loads cleanly', async () => {
  const dir = tmp();
  try {
    const r = await run(['init'], dir);
    assert.equal(r.code, 0);
    const written = JSON.parse(readFileSync(join(dir, '.codegrowth.json'), 'utf8'));
    assert.equal(written.points, 8);
    const schema = JSON.parse(readFileSync(new URL('../schema/codegrowth.schema.json', import.meta.url), 'utf8'));
    assert.equal(written.$schema, schema.$id);
    assert.deepEqual(loadConfig(dir), DEFAULT_CONFIG);
    assert.equal((await run(['init'], dir)).code, 1, 'refuses to overwrite');
    assert.equal((await run(['init', '--force'], dir)).code, 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('parseArgs handles values, aliases, negation and errors', () => {
  const spec = { points: 'number', json: 'boolean', svg: 'boolean', C: 'string', cwd: 'string', alias: { C: 'cwd' } };
  const { opts, positional } = parseArgs(['x', '--points=4', '--json', '--no-svg', '-C', '/r'], spec);
  assert.deepEqual(opts, { points: 4, json: true, svg: false, cwd: '/r' });
  assert.deepEqual(positional, ['x']);
  assert.throws(() => parseArgs(['--nope'], spec), /unknown option/);
  assert.throws(() => parseArgs(['--points'], spec), /needs a value/);
});

// help.test.js covers help; cli-diagnostics.test.js covers unknown commands.
test('--version prints the version', async () => {
  assert.match((await run(['--version'])).stdout, /^\d+\.\d+\.\d+/);
});
