import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, addVisit, computeState, undo, editVisit, previewVisit, swapStarter, InputError } from '../src/core/x01.js';

const single = (cfg = {}, bullWinner = 0) =>
  createGame({ sides: [{ players: ['Anna'] }, { players: ['Ben'] }], config: cfg, bullWinner });

const play = (g, visits) => visits.reduce((acc, v) => addVisit(acc, v), g);

test('Punkte werden abgezogen, Seiten wechseln sich ab', () => {
  let g = play(single(), [60, 45, 100]);
  const s = computeState(g);
  assert.deepEqual(s.remaining, [341, 456]);
  assert.equal(s.toThrow, 1);
  assert.equal(s.playerToThrow, 'Ben');
});

test('Ausbullen bestimmt den ersten Werfer', () => {
  const s = computeState(single({}, 1));
  assert.equal(s.toThrow, 1);
});

test('Überworfen: unter 0, auf 1 oder auf 0 ohne Doppel möglich', () => {
  let g = play(single({ startScore: 101 }), [60, 0]); // Anna Rest 41
  g = addVisit(g, 45); // Bust: unter 0
  let s = computeState(g);
  assert.equal(s.remaining[0], 41);
  assert.equal(s.currentLeg.visits.at(-1).bust, true);
  g = play(g, [0, 40]); // Ben 0, Anna Rest 1 -> Bust
  s = computeState(g);
  assert.equal(s.remaining[0], 41);
});

test('Nicht ausmachbarer Rest wird als Eingabefehler abgelehnt', () => {
  const g = play(single({ startScore: 169 + 60 }), [60, 0]); // Anna Rest 169
  assert.throws(() => addVisit(g, 169), InputError);
});

test('Ungültige Punktzahlen werden abgelehnt', () => {
  assert.throws(() => addVisit(single(), 179), InputError);
  assert.throws(() => addVisit(single(), 181), InputError);
  assert.throws(() => addVisit(single(), -1), InputError);
});

test('Checkout beendet das Leg, Anwurf wechselt', () => {
  let g = play(single({ startScore: 101, legsBestOf: 3 }), [61, 0]);
  g = addVisit(g, { score: 40, darts: 1, dartsAtDouble: 1 });
  const s = computeState(g);
  assert.equal(s.legs.length, 1);
  assert.equal(s.legs[0].winner, 0);
  assert.deepEqual(s.legsInSet, [1, 0]);
  assert.equal(s.toThrow, 1, 'im 2. Leg beginnt Ben');
});

test('Checkout braucht genug Darts', () => {
  const g = play(single({ startScore: 230 }), [60, 0]); // Rest 170
  assert.throws(() => addVisit(g, { score: 170, darts: 2 }), InputError);
  const ok = addVisit(g, { score: 170, darts: 3, dartsAtDouble: 1 });
  assert.equal(computeState(ok).legs.length, 1);
});

test('Best of 5 Legs: wer 3 Legs hat, gewinnt', () => {
  let g = single({ startScore: 40, legsBestOf: 5 });
  // Jedes Leg: der Anwerfende macht 40 mit einem Dart.
  for (let i = 0; i < 4; i++) g = addVisit(g, { score: 40, darts: 1 });
  let s = computeState(g);
  assert.deepEqual(s.legsInSet, [2, 2]);
  assert.equal(s.finished, false);
  g = addVisit(g, { score: 40, darts: 1 });
  s = computeState(g);
  assert.equal(s.finished, true);
  assert.equal(s.winner, 0);
  assert.throws(() => addVisit(g, 20), InputError);
});

test('Sets: Best of 3 Sets mit Best of 3 Legs', () => {
  let g = single({ startScore: 40, legsBestOf: 3, setsBestOf: 3 });
  // Anna gewinnt jedes Leg, auch wenn Ben anwirft.
  const annaWinsLeg = (acc) => {
    const s = computeState(acc);
    if (s.toThrow === 1) acc = addVisit(acc, 0);
    return addVisit(acc, { score: 40, darts: 1 });
  };
  for (let i = 0; i < 4; i++) g = annaWinsLeg(g);
  let s = computeState(g);
  assert.deepEqual(s.sets, [2, 0]);
  assert.equal(s.finished, true);
});

test('Doppel: Wurfreihenfolge T1S1, T2S1, T1S2, T2S2', () => {
  let g = createGame({ sides: [{ players: ['A1', 'A2'] }, { players: ['B1', 'B2'] }] });
  const order = [];
  for (let i = 0; i < 6; i++) {
    order.push(computeState(g).playerToThrow);
    g = addVisit(g, 20);
  }
  assert.deepEqual(order, ['A1', 'B1', 'A2', 'B2', 'A1', 'B1']);
});

test('Undo nimmt die letzte Aufnahme zurück, auch über ein Leg-Ende', () => {
  let g = play(single({ startScore: 101 }), [61, 0]);
  g = addVisit(g, { score: 40, darts: 2 });
  assert.equal(computeState(g).legs.length, 1);
  g = undo(g);
  const s = computeState(g);
  assert.equal(s.legs.length, 0);
  assert.equal(s.remaining[0], 40);
});

test('Frühere Aufnahme korrigieren rechnet alles neu', () => {
  let g = play(single(), [60, 45, 100, 26]);
  g = editVisit(g, 0, 100);
  assert.deepEqual(computeState(g).remaining, [301, 430]);
});

test('Korrektur, die das Spiel ungültig macht, wird abgelehnt', () => {
  // Mit 100 im ersten Wurf wäre das Spiel vorbei, es folgen aber noch Aufnahmen.
  const g = play(single({ startScore: 100, legsBestOf: 1 }), [60, 0, 20, 0]);
  assert.throws(() => editVisit(g, 0, { score: 100, darts: 2 }), InputError);
});

test('previewVisit erkennt Checkout und Bust', () => {
  const g = play(single({ startScore: 101 }), [61, 0]);
  assert.equal(previewVisit(g, 40).checkout, true);
  assert.equal(previewVisit(g, 40).minDarts, 1);
  assert.equal(previewVisit(g, 39).bust, true);
  assert.equal(previewVisit(g, 20).remainingAfter, 20);
});

test('Anwurf im 1. Leg tauschen ordnet die Aufnahmen neu zu', () => {
  let g = play(single(), [60, 45]);
  g = swapStarter(g);
  const s = computeState(g);
  assert.equal(s.currentLeg.starter, 1);
  assert.deepEqual(s.remaining, [456, 441]);
});

test('Anwurf in einem späteren Leg tauschen, danach weiter abwechselnd', () => {
  let g = single({ startScore: 40, legsBestOf: 5 });
  g = addVisit(g, { score: 40, darts: 1 }); // Leg 1: Anna wirft an und gewinnt
  assert.equal(computeState(g).currentLeg.starter, 1); // Leg 2: Ben
  g = swapStarter(g);
  assert.equal(computeState(g).currentLeg.starter, 0); // korrigiert: Anna
  assert.equal(computeState(g).legs[0].starter, 0, 'Leg 1 bleibt unverändert');
  g = addVisit(g, { score: 40, darts: 1 });
  assert.equal(computeState(g).currentLeg.starter, 1, 'Leg 3 wechselt wieder');
});

test('Spielernamen nachträglich ändern', async () => {
  const { createGame, addVisit, renamePlayers, computeState } = await import('../src/core/x01.js');
  let g = createGame({ sides: [{ players: ['Spieler 1'] }, { name: 'Gastverein', players: ['Gast 1'] }] });
  g = addVisit(g, { score: 60 });
  g = renamePlayers(g, 0, ['Anna']);
  g = renamePlayers(g, 1, ['']);
  assert.equal(g.sides[0].name, 'Anna');
  assert.equal(g.sides[1].name, 'Gastverein');
  assert.equal(g.sides[1].players[0], 'Gast 1');
  assert.equal(computeState(g).currentLeg.visits[0].playerName, 'Anna');
});

test('1001 als Startwert', () => {
  const s = computeState(play(single({ startScore: 1001 }), [180, 100]));
  assert.deepEqual(s.remaining, [821, 901]);
});
