import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeRoster } from '../src/services/roster.ts';

test('pending uses registered IDs, excludes duplicate and former guest reports', () => {
  const roster = ['a','b','c','d','e'];
  assert.equal(summarizeRoster(roster, []).pending, 5);
  const rows = ['a:safe','b:safe','b:need_help','c:unable_to_move','d:pending','former:safe']
    .map(pair => { const [guestUid, status] = pair.split(':'); return { guestUid, status }; });
  assert.deepEqual(summarizeRoster(roster, rows),
    { registered: 5, total: 4, pending: 2, safe: 2, needHelp: 1, unableToMove: 1 });
});
