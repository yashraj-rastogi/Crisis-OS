import test from 'node:test';
import assert from 'node:assert/strict';
import { deliveryState, deliveryLabel } from '../src/services/delivery.ts';

test('only server-confirmed responses are shown as recorded', () => {
  for (let i = 0; i < 16; i++) {
    const flags = [1,2,4,8].map(bit => Boolean(i & bit));
    const state = deliveryState(...flags);
    assert.equal(state === 'confirmed', i === 1);
    assert.equal(state === 'queued', flags[3]);
    assert.doesNotMatch(deliveryLabel[state], /staff notified|help is coming|dispatched/i);
  }
});
