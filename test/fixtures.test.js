import { test } from 'node:test';
import assert from 'node:assert/strict';
import { saveFixture, deleteFixture, upcoming, formatDate } from '../src/core/fixtures.js';

test('Spielplan: anlegen, ändern, sortieren, löschen', () => {
  let l = saveFixture([], { id: 'a', date: '2027-01-15', team: 'C2', home: 'DC Neuwerk', away: 'Pusemuckel' });
  l = saveFixture(l, { id: 'b', date: '2026-12-18', time: '19:30', team: 'E1', home: 'Gegner', away: 'DC Neuwerk' });
  assert.deepEqual(l.map((x) => x.id), ['b', 'a']);
  l = saveFixture(l, { id: 'a', date: '2026-12-01', team: 'C2', home: 'DC Neuwerk', away: 'Pusemuckel' }); // verlegt
  assert.deepEqual(l.map((x) => x.id), ['a', 'b']);
  const u = upcoming(l, '2026-12-11');
  assert.deepEqual([u.next.map((x) => x.id), u.past.map((x) => x.id)], [['b'], ['a']]);
  assert.equal(deleteFixture(l, 'a').length, 1);
  assert.throws(() => saveFixture(l, { date: '', home: 'A', away: 'B' }), /Datum/);
  assert.throws(() => saveFixture(l, { date: '2026-12-01', home: 'A', away: 'a' }), /gleich/);
  assert.equal(formatDate('2026-12-18'), 'Fr 18.12.2026');
});
