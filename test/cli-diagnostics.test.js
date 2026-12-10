import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { FixtureRepo } from './fixture.js';

const cliPath = fileURLToPath(new URL('../cli/codegrowth.js', import.meta.url));

function invokeCli(args, cwd, { debug = '', input = '' } = {}) {
  const result = spawnSync(process.execPath, [cliPath, ...args], {
    cwd,
    encoding: 'utf8',
    input,
    env: { ...process.env, CODEGROWTH_DEBUG: debug, CODEGROWTH_DISABLE: '' },
  });
  if (result.error) throw result.error;
  return result;
}

test('CLI reports invalid commands, options and missing history with exit code 2', (t) => {
  const repo = new FixtureRepo();
  t.after(() => repo.cleanup());
  const cases = [
    [['unknown-command'], /codegrowth: unknown command "unknown-command"/],
    [['snapshot', '--not-an-option'], /codegrowth: unknown option --not-an-option/],
    [['snapshot', '--by'], /codegrowth: option --by needs a value/],
    [['diff'], /codegrowth: usage: codegrowth diff <base> \[<head>\]/],
    [['ai'], /codegrowth: the repository has no commits yet/],
    [['ai', '--cwd', join(repo.dir, 'missing')], /codegrowth: not a git repository:/],
    [['hook', 'unknown-event'], /codegrowth: unknown hook event "unknown-event"/],
  ];

  for (const [args, diagnostic] of cases) {
    const { status, stdout, stderr } = invokeCli(args, repo.dir);
    assert.equal(status, 2, args.join(' '));
    assert.equal(stdout, '', args.join(' '));
    assert.match(stderr, diagnostic);
  }
});

test('config prints the resolved configuration and diagnoses a missing explicit file', (t) => {
  const repo = new FixtureRepo();
  t.after(() => repo.cleanup());
  repo.write({ 'custom.json': '{"readme":{"offer":false}}' });

  const resolved = invokeCli(['config', '--config', join(repo.dir, 'custom.json')], repo.dir);
  assert.equal(resolved.status, 0);
  assert.equal(resolved.stderr, '');
  assert.equal(JSON.parse(resolved.stdout).readme.offer, false);

  const missing = invokeCli(['config', '--config', join(repo.dir, 'missing.json')], repo.dir);
  assert.equal(missing.status, 2);
  assert.equal(missing.stdout, '');
  assert.match(missing.stderr, /codegrowth: config file not found: .*missing\.json/);
});

test('hook config errors leave the hook successful and are reported in debug mode', (t) => {
  const repo = new FixtureRepo();
  t.after(() => repo.cleanup());
  repo.write({ '.codegrowth.json': '{' });
  const input = JSON.stringify({ cwd: repo.dir });

  const quiet = invokeCli(['hook', 'stop'], repo.dir, { input });
  assert.equal(quiet.status, 0);
  assert.equal(quiet.stdout, '');
  assert.equal(quiet.stderr, '');

  const debug = invokeCli(['hook', 'stop'], repo.dir, { input, debug: '1' });
  assert.equal(debug.status, 0);
  assert.equal(debug.stdout, '');
  assert.match(debug.stderr, /codegrowth hook: Error: could not read .*\.codegrowth\.json/);
});
