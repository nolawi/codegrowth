import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { main } from '../src/cli.js';
import { DAY, FixtureRepo, lines, T0 } from './fixture.js';
import { run } from './helpers.js';

function repo() {
  const r = new FixtureRepo();
  r.commit(T0, { 'README.md': '# Demo\n', 'src/a.js': lines(50) });
  r.commit(T0 + 7 * DAY, { 'src/b.js': lines(30) });
  return r;
}

test('snapshot --json reports whether the README has a block', async () => {
  const r = repo();
  try {
    let { stdout } = await run(['snapshot', '--json'], r.dir, { env: {} });
    assert.deepEqual(JSON.parse(stdout).readme, { file: 'README.md', exists: true, block: 'missing', offer: true });
    await run(['readme', '--no-svg'], r.dir, { env: {} });
    ({ stdout } = await run(['snapshot', '--json'], r.dir, { env: {} }));
    assert.equal(JSON.parse(stdout).readme.block, 'present');
  } finally { r.cleanup(); }
});

test('snapshot prints the README tip only on a terminal, outside CI, when there is no block', async () => {
  const r = repo();
  try {
    assert.match((await run(['snapshot'], r.dir, { tty: true, env: {} })).stdout, /Tip: run "codegrowth readme" to keep this chart in README\.md/);
    assert.doesNotMatch((await run(['snapshot'], r.dir, { env: {} })).stdout, /Tip:/);
    assert.doesNotMatch((await run(['snapshot'], r.dir, { tty: true, env: { GITHUB_ACTIONS: 'true' } })).stdout, /Tip:/);
    assert.doesNotMatch((await run(['snapshot'], r.dir, { tty: true, env: { CI: '1' } })).stdout, /Tip:/);
    await run(['readme', '--no-svg'], r.dir, { env: {} });
    assert.doesNotMatch((await run(['snapshot'], r.dir, { tty: true, env: {} })).stdout, /Tip:/);
  } finally { r.cleanup(); }
});

test('readme --decline saves offer: false, keeps other settings and writes no block', async () => {
  const r = repo();
  try {
    r.write({ '.codegrowth.json': JSON.stringify({ points: 6, readme: { rows: 3 } }) });
    const { code, stdout } = await run(['readme', '--decline'], r.dir, { env: {} });
    assert.equal(code, 0);
    assert.match(stdout, /offer": false/);
    assert.deepEqual(JSON.parse(readFileSync(join(r.dir, '.codegrowth.json'), 'utf8')), { points: 6, readme: { rows: 3, offer: false } });
    assert.equal(readFileSync(join(r.dir, 'README.md'), 'utf8'), '# Demo\n');
    assert.ok(!existsSync(join(r.dir, '.codegrowth')));
    assert.doesNotMatch((await run(['snapshot'], r.dir, { tty: true, env: {} })).stdout, /Tip:/);
    assert.equal(JSON.parse((await run(['snapshot', '--json'], r.dir, { env: {} })).stdout).readme.offer, false);
  } finally { r.cleanup(); }
});

test('readme --decline names a broken config file and leaves it unchanged', async () => {
  const r = repo();
  try {
    const cfgPath = join(r.dir, '.codegrowth.json');
    r.write({ '.codegrowth.json': '{bad' });
    await assert.rejects(() => run(['readme', '--decline'], r.dir, { env: {} }), /could not read .*\.codegrowth\.json:/);
    assert.equal(readFileSync(cfgPath, 'utf8'), '{bad');

    const otherPath = join(r.dir, 'other.json');
    r.write({ 'other.json': '{broken' });
    await assert.rejects(() => run(['readme', '--decline', '-c', otherPath], r.dir, { env: {} }), /could not read .*other\.json:/);
    assert.equal(readFileSync(otherPath, 'utf8'), '{broken');
  } finally { r.cleanup(); }
});

test('a shallow clone is reported in JSON and warned about on stderr', async () => {
  const { execFileSync } = await import('node:child_process');
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const r = repo();
  const dest = mkdtempSync(join(tmpdir(), 'codegrowth-shallow-'));
  try {
    execFileSync('git', ['clone', '-q', '--depth', '1', `file://${r.dir.split('\\').join('/')}`, dest], { stdio: 'ignore' });
    let stderr = '';
    const io = { cwd: dest, env: {}, stdout: { write() {} }, stderr: { write: (s) => { stderr += s; } } };
    assert.equal(await main(['snapshot'], io), 0);
    assert.match(stderr, /shallow.*git fetch --unshallow/);
    assert.equal(JSON.parse((await run(['snapshot', '--json'], dest, { env: {} })).stdout).shallow, true);
    assert.equal(JSON.parse((await run(['snapshot', '--json'], r.dir, { env: {} })).stdout).shallow, false);
  } finally { r.cleanup(); rmSync(dest, { recursive: true, force: true }); }
});
