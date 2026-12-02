import test from 'node:test';
import assert from 'node:assert/strict';
import { ago } from './format.js';

test('relative times in Maltese', () => {
  const now = 1_700_000_000_000;
  assert.equal(ago(now - 10_000, now), 'issa');
  assert.equal(ago(now - 5 * 60_000, now), '5 min ilu');
  assert.equal(ago(now - 60 * 60_000, now), 'siegħa ilu');
  assert.equal(ago(now - 3 * 3600_000, now), '3 sigħat ilu');
  assert.equal(ago(now - 30 * 3600_000, now), 'ilbieraħ');
  assert.equal(ago(now - 3 * 86400_000, now), '3 ijiem ilu');
  assert.match(ago(now - 30 * 86400_000, now), /^\d+\/\d+\/\d\d$/);
});
