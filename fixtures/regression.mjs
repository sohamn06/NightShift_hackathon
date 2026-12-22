import assert from 'node:assert/strict';
import test from 'node:test';
import { isExpired } from './expiry.mjs';

for (const [name, now, expected] of [
  ['before expiry', 99, false],
  ['at expiry', 100, true],
  ['after expiry', 101, true],
]) {
  test(name, () => assert.equal(isExpired(now, 100), expected));
}
