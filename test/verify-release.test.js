import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyRefs } from '../scripts/verify-release.js';

test('checks lightweight and annotated release refs', () => {
  const refs = 'abc refs/tags/v1.2.3^{}\nobject refs/tags/v1.2.3\nabc refs/tags/stable';
  assert.doesNotThrow(() => verifyRefs('v1.2.3', refs));
  assert.throws(() => verifyRefs('v1.2.3', 'abc refs/tags/stable'), /Missing remote tag/);
  assert.throws(() => verifyRefs('v1.2.3', 'abc refs/tags/v1.2.3'), /Missing stable/);
  assert.throws(() => verifyRefs('v1.2.3', 'abc refs/tags/v1.2.3\ndef refs/tags/stable'), /differs/);
});
