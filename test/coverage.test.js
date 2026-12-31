import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('coverage script runs the suite with a line and branch floor', () => {
  const { scripts } = JSON.parse(read('package.json'));
  assert.match(scripts.coverage, /--experimental-test-coverage/);
  assert.match(scripts.coverage, /--test-coverage-lines=90\b/);
  assert.match(scripts.coverage, /--test-coverage-branches=80\b/);
});

test('CI runs coverage on ubuntu with node 22 and publishes the table', () => {
  const ci = read('.github/workflows/ci.yml');
  assert.match(ci, /\n  coverage:\n/);
  const job = ci.slice(ci.indexOf('\n  coverage:\n'));
  assert.match(job, /runs-on: ubuntu-latest/);
  assert.match(job, /node-version: 22/);
  assert.match(job, /npm run coverage/);
  assert.match(job, /GITHUB_STEP_SUMMARY/);
});
