import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, symlinkSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { sessionLimit, disabledRepos, trackingOff } from '../src/session.js';

function withEnv(values, fn) {
  const old = Object.fromEntries(Object.keys(values).map(k => [k, process.env[k]]));
  try {
    for (const [k, v] of Object.entries(values)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    return fn();
  } finally {
    for (const [k, v] of Object.entries(old)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

test('session limit combines plugin options, configured lines and percentage', () => {
  const config = { session: { maxLines: 100, maxPct: 10 } };
  const key = 'CLAUDE_PLUGIN_OPTION_SESSION_MAX_LINES';
  withEnv({ [key]: '80' }, () => {
    assert.equal(sessionLimit(config), 80);
    assert.equal(sessionLimit(config, { baseLines: 2000 }), 80);
    assert.equal(sessionLimit(config, { baseLines: 200 }), 20);
    assert.equal(sessionLimit(config, { baseLines: 1 }), 1);
  });
  for (const value of ['0', 'invalid', undefined]) withEnv({ [key]: value }, () => {
    assert.equal(sessionLimit(config, {}), 100);
  });
});

test('disabled repositories expand home and trailing wildcards', () => {
  const key = 'CLAUDE_PLUGIN_OPTION_DISABLED_REPOS';
  const a = join(tmpdir(), 'a'), b = join(tmpdir(), 'b');
  withEnv({ [key]: `~/work, ${a}\n${b}/*, , \n` }, () => {
    assert.deepEqual(disabledRepos(), [join(homedir(), 'work'), resolve(a), resolve(b)]);
  });
});

test('trackingOff respects explicit flags and folder boundaries', () => {
  const dir = mkdtempSync(join(tmpdir(), 'codegrowth-settings-'));
  const app = join(dir, 'app'), sibling = join(dir, 'app2'), link = join(dir, 'link');
  mkdirSync(app); mkdirSync(sibling); mkdirSync(join(app, 'repo'));
  const keys = { CODEGROWTH_DISABLE: undefined, CLAUDE_PLUGIN_OPTION_DISABLED_REPOS: undefined };
  try {
    for (const flag of ['1', 'true', 'yes', 'on']) withEnv({ ...keys, CODEGROWTH_DISABLE: flag }, () => {
      assert.equal(trackingOff(sibling), true);
    });
    withEnv({ ...keys, CODEGROWTH_DISABLE: '0', CLAUDE_PLUGIN_OPTION_DISABLED_REPOS: app }, () => {
      assert.equal(trackingOff(join(app, 'repo')), true);
      assert.equal(trackingOff(sibling), false);
      if (process.platform !== 'win32') {
        symlinkSync(app, link, 'dir');
        assert.equal(trackingOff(join(link, 'repo')), true);
      }
    });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
