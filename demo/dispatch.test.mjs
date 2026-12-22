import assert from 'node:assert/strict';
import test from 'node:test';
import { pickupClosed, fitsInVan, canRetry } from './dispatch.mjs';

// Test names identify the affected rule; the three boundaries are independent.
for (const [rule, check, limit, expected] of [
  ['pickupClosed', pickupClosed, Date.UTC(2026, 5, 1, 16), [false, true, true]],
  ['fitsInVan', fitsInVan, 2000, [true, true, false]],
  ['canRetry', canRetry, 3, [true, false, false]],
]) {
  for (const [index, offset] of [-1, 0, 1].entries()) {
    test(`${rule} offset ${offset}`, () => assert.equal(check(limit + offset, limit), expected[index]));
  }
}
