import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fmtNum, sparkText } from '../src/format.js';

test('sparkText: scales from lowest to highest', () => {
  assert.equal(sparkText([0, 7]), '▁█');
  assert.equal(sparkText([1, 2, 3, 4, 5, 6, 7, 8]), '▁▂▃▄▅▆▇█');
  assert.equal(sparkText([8, 1]), '█▁');
});

test('sparkText: flat, single and empty series', () => {
  assert.equal(sparkText([5, 5, 5]), '▄▄▄');
  assert.equal(sparkText([5]), '▄');
  assert.equal(sparkText([]), '');
});

test('fmtNum: values that round to 1000k print as 1M', () => {
  assert.equal(fmtNum(999499), '999k');
  assert.equal(fmtNum(999500), '1M');
  assert.equal(fmtNum(999999), '1M');
  assert.equal(fmtNum(-999700), '-1M');
  assert.equal(fmtNum(12000), '12k');
  assert.equal(fmtNum(1500000), '1.5M');
});

test('sumChanges handles growth, shrinkage and empty input', async () => {
  const { sumChanges } = await import('../src/format.js');
  assert.deepEqual(sumChanges([{ delta: 5 }, { delta: -3 }]), { added: 5, removed: 3 });
  assert.deepEqual(sumChanges([]), { added: 0, removed: 0 });
});
