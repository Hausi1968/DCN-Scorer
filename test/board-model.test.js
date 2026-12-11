import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBoard, describeFormat } from '../src/renderer/board-model.js';
import { createGame, addVisit } from '../src/core/x01.js';

test('Anzeige: Rest, aktiver Spieler, Checkout-Vorschlag, Statistik', () => {
  let g = createGame({ sides: [{ players: ['Anna'] }, { players: ['Ben'] }] });
  for (const v of [180, 60, 180, 60]) g = addVisit(g, v);
  const b = buildBoard(g, { statKeys: ['average', 'count180'] });
  assert.equal(b.sides[0].remaining, 141);
  assert.equal(b.sides[0].active, true);
  assert.deepEqual(b.sides[0].checkout, ['T20', 'T19', 'D12']);
  assert.deepEqual(b.sides[0].stats.map((s) => s.value), ['180,00', '2']);
  assert.equal(b.legVisits.length, 4);
  assert.deepEqual(b.sides.map((x) => x.darts), [6, 6]);
});

test('Anzeige ohne Sets zeigt gewonnene Legs auch nach Spielende', () => {
  let g = createGame({ sides: [{ players: ['Anna'] }, { players: ['Ben'] }], config: { startScore: 40, legsBestOf: 1 } });
  g = addVisit(g, { score: 40, darts: 1 });
  const b = buildBoard(g);
  assert.equal(b.finished, true);
  assert.equal(b.sides[0].legs, 1);
});

test('Formatbeschreibung', () => {
  assert.equal(describeFormat({ startScore: 501, doubleOut: true, doubleIn: false, legsBestOf: 5, setsBestOf: 1 }),
    '501 · Double-Out · Best of 5 Legs');
});
