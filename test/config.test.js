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
  try {
    writeFileSync(join(dir, '.codegrowth.json'), JSON.stringify({ by: 'year', categories: { vendor: [] } }));
    assert.throws(() => loadConfig(dir), /"by" must be one of[\s\S]*unknown category "vendor"/);
    writeFileSync(join(dir, '.codegrowth.json'), JSON.stringify({ alerts: { disable: ['nope'] } }));
    assert.throws(() => loadConfig(dir), /unknown alert "nope" in "alerts.disable"/);
    writeFileSync(join(dir, '.codegrowth.json'), JSON.stringify({ alerts: { disable: ['deps-jump'] } }));
    assert.deepEqual(loadConfig(dir).alerts.disable, ['deps-jump']);
    writeFileSync(join(dir, '.codegrowth.json'), JSON.stringify({ session: { maxPct: 150 } }));
    assert.throws(() => loadConfig(dir), /"session.maxPct" must be a number from 0 to 100/);
    writeFileSync(join(dir, '.codegrowth.json'), JSON.stringify({ readme: { chart: 'pie' } }));
    assert.throws(() => loadConfig(dir), /"readme.chart" must be "line" or "area"/);
    writeFileSync(join(dir, '.codegrowth.json'), JSON.stringify({ readme: { chart: 'area' } }));
    assert.equal(loadConfig(dir).readme.chart, 'area');
    writeFileSync(join(dir, '.codegrowth.json'), JSON.stringify({ session: { enabled: 'no' } }));
    assert.throws(() => loadConfig(dir), /"session\.enabled" must be true or false/);
    writeFileSync(join(dir, '.codegrowth.json'), JSON.stringify({ session: { maxLines: 'lots' } }));
    assert.throws(() => loadConfig(dir), /"session\.maxLines" must be a whole number of 1 or more/);
    writeFileSync(join(dir, '.codegrowth.json'), JSON.stringify({ readme: { rows: -3 } }));
    assert.throws(() => loadConfig(dir), /"readme\.rows" must be a whole number of 1 or more/);
    writeFileSync(join(dir, '.codegrowth.json'), JSON.stringify({ readme: { sparkline: 'yes' } }));
    assert.throws(() => loadConfig(dir), /"readme\.sparkline" must be true or false/);
    writeFileSync(join(dir, '.codegrowth.json'), JSON.stringify({ readme: { alerts: 1 } }));
    assert.throws(() => loadConfig(dir), /"readme\.alerts" must be true or false/);
    writeFileSync(join(dir, '.codegrowth.json'), JSON.stringify({ maxFileBytes: 0 }));
    assert.throws(() => loadConfig(dir), /"maxFileBytes" must be a positive number/);
    writeFileSync(join(dir, '.codegrowth.json'), JSON.stringify({ ignore: ['dist/', 42] }));
    assert.throws(() => loadConfig(dir), /"ignore" entries must be strings/);
    writeFileSync(join(dir, '.codegrowth.json'), JSON.stringify({ poinst: 10 }));
    assert.throws(() => loadConfig(dir), /unknown option "poinst" \(did you mean "points"\?\)/);
    writeFileSync(join(dir, '.codegrowth.json'), JSON.stringify({ completelyBogusKey: true }));
    assert.throws(() => loadConfig(dir), /unknown option "completelyBogusKey"/);
    writeFileSync(join(dir, '.codegrowth.json'), '{ nope');
    assert.throws(() => loadConfig(dir), /could not read/);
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
    assert.doesNotThrow(() => loadConfig(dir));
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

test('help, version and unknown commands', async () => {
  assert.match((await run(['help'])).stdout, /Usage: codegrowth/);
  assert.match((await run(['--version'])).stdout, /^\d+\.\d+\.\d+/);
  const r = await run(['bogus']);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /unknown command "bogus"/);
});
