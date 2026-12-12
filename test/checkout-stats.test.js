import { test } from 'node:test';
import assert from 'node:assert/strict';
import { suggestCheckout } from '../src/core/checkout.js';
import { minDartsToFinish, isFinishable } from '../src/core/darts.js';
import { createGame, addVisit, computeState } from '../src/core/x01.js';
import { computeStats } from '../src/core/stats.js';

const value = (label) => {
  if (label === 'Bull') return 50;
  if (label === '25') return 25;
  const n = Number(label.slice(1));
  return { S: 1, D: 2, T: 3 }[label[0]] * n;
};

test('Checkout-Vorschläge: bekannte Wege', () => {
  assert.deepEqual(suggestCheckout(170), ['T20', 'T20', 'Bull']);
  assert.deepEqual(suggestCheckout(40), ['D20']);
  assert.deepEqual(suggestCheckout(100), ['T20', 'D20']);
  assert.deepEqual(suggestCheckout(50), ['Bull']);
  assert.equal(suggestCheckout(169), null);
  assert.equal(suggestCheckout(1), null);
  assert.equal(suggestCheckout(171), null);
});

test('Checkout-Vorschläge: jeder Weg geht auf und endet auf einem Doppel', () => {
  for (let r = 2; r <= 170; r++) {
    const route = suggestCheckout(r);
    assert.equal(route !== null, isFinishable(r), `Rest ${r}`);
    if (!route) continue;
    assert.equal(route.map(value).reduce((a, b) => a + b, 0), r, `Summe bei ${r}`);
    const last = route.at(-1);
    assert.ok(last === 'Bull' || last.startsWith('D'), `Doppel bei ${r}`);
    assert.equal(route.length, minDartsToFinish(r), `kürzester Weg bei ${r}`);
  }
});

test('Checkout-Vorschlag respektiert verbleibende Darts', () => {
  assert.equal(suggestCheckout(170, 2), null);
  assert.deepEqual(suggestCheckout(40, 1), ['D20']);
});

test('Statistik: Average, First 9, 180er, Highfinish, Doppelquote, Short Legs', () => {
  let g = createGame({ sides: [{ players: ['Anna'] }, { players: ['Ben'] }], config: { legsBestOf: 1 } });
  const visits = [180, 60, 180, 60, 81, 60, { score: 60, darts: 2, dartsAtDouble: 2 }];
  // Anna: 180, 180, 81 -> Rest 60; dann 60 mit 2 Darts (beide aufs Doppel)
  for (const v of visits) g = addVisit(g, v);
  const st = computeStats(computeState(g));
  const anna = st.sides[0];
  assert.equal(anna.darts, 11);
  assert.equal(anna.average, Math.round((501 / 11) * 3 * 100) / 100);
  assert.equal(anna.first9, Math.round((441 / 9) * 3 * 100) / 100);
  assert.equal(anna.count180, 2);
  assert.equal(anna.highFinish, 60);
  assert.equal(anna.checkoutRate, 50);
  assert.equal(anna.shortLegs, 1);
  assert.equal(st.sides[1].average, 60);
  assert.equal(st.sides[1].checkoutRate, null);
});

test('Statistik: Bust zählt 0 Punkte mit 3 Darts', () => {
  let g = createGame({ sides: [{ players: ['Anna'] }, { players: ['Ben'] }], config: { startScore: 101 } });
  for (const v of [61, 0, 60]) g = addVisit(g, v); // Anna Rest 40, wirft 60 -> Bust
  const st = computeStats(computeState(g));
  assert.equal(st.sides[0].points, 61);
  assert.equal(st.sides[0].darts, 6);
});
