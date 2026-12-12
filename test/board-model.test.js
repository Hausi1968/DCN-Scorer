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

test('letzte Würfe: höchstens 4 je Seite, älteste zuerst', async () => {
  const { createGame, addVisit } = await import('../src/core/x01.js');
  const { buildBoard } = await import('../src/renderer/board-model.js');
  let g = createGame({ sides: [{ players: ['A'] }, { players: ['B'] }], config: { startScore: 501, legsBestOf: 1 }, bullWinner: 0 });
  for (const s of [60, 41, 100, 45, 26, 85, 140, 22, 81, 60]) g = addVisit(g, { score: s });
  const b = buildBoard(g, { lastVisits: 4 });
  assert.deepEqual(b.sides[0].lastVisits.map((v) => v.score), [100, 26, 140, 81]);
  assert.deepEqual(b.sides[1].lastVisits.map((v) => v.score), [45, 85, 22, 60]);
});

test('neues Leg beginnt leer, Leg-Zusammenfassung nennt Gewinner, Darts und Stand', async () => {
  const { legSummary } = await import('../src/renderer/board-model.js');
  let g = createGame({ sides: [{ name: 'Heim', players: ['A'] }, { name: 'Gast', players: ['B'] }], config: { startScore: 101, legsBestOf: 3 }, bullWinner: 0 });
  for (const s of [60, 0]) g = addVisit(g, { score: s });
  g = addVisit(g, { score: 41, darts: 2, dartsAtDouble: 1 });
  const b = buildBoard(g);
  assert.equal(b.showingPreviousLeg, false);
  assert.deepEqual(b.sides.map((s) => s.darts), [0, 0]);
  assert.equal(b.legVisits.length, 0);
  assert.equal(b.legNumber, 2);
  const sum = legSummary(g);
  assert.equal(sum.winnerName, 'Heim');
  assert.equal(sum.player, 'A');
  assert.equal(sum.checkout, 41);
  assert.deepEqual(sum.darts, [5, 3]);
  assert.deepEqual(sum.legs, [1, 0]);
  assert.equal(sum.matchFinished, false);
});

test('Average: Leg und Spiel getrennt, neues Leg beginnt ohne Leg-Average', () => {
  let g = createGame({ sides: [{ players: ['Anna'] }, { players: ['Ben'] }], config: { startScore: 101, legsBestOf: 3 } });
  g = addVisit(g, 60); g = addVisit(g, 20);
  g = addVisit(g, { score: 41, darts: 3 }); // Anna checkt 101 mit 6 Darts: Leg-Avg 50,50
  let b = buildBoard(g, { statKeys: ['average'] });
  assert.equal(b.sides[0].stats[0].value, '50,50');
  assert.equal(b.sides[0].stats[0].legValue, '–'); // neues Leg, noch nichts geworfen
  g = addVisit(g, 60); // Ben wirft im 2. Leg zuerst (Anwurf wechselt)
  g = addVisit(g, 30);  // Anna 30 im 2. Leg
  b = buildBoard(g, { statKeys: ['average'] });
  assert.equal(b.sides[0].stats[0].legValue, '30,00');
  assert.equal(b.sides[0].stats[0].value, '43,67'); // 131 Punkte / 9 Darts
  assert.equal(b.sides[1].stats[0].legValue, '60,00');
});
