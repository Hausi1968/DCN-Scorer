// Checkout-Vorschläge für Double-Out (2 bis 170 Rest).
import { ALL_DARTS, isFinishable } from './darts.js';

// Bevorzugte Doppel zum Ausmachen (vorne = beliebter).
const DOUBLE_PREF = ['D20', 'D16', 'D18', 'D10', 'D12', 'D8', 'D14', 'D19', 'D17', 'D15', 'D13', 'D11',
  'D9', 'D6', 'D4', 'D7', 'D5', 'D3', 'D2', 'D1', 'Bull'];

// Bevorzugte Vorbereitungs-Darts (vorne = beliebter). Hohe Trebles zuerst, danach Singles,
// niedrige Trebles erst später, weil man sie seltener anspielt.
const SETUP_PREF = ['T20', 'T19', 'T18', 'S20', 'T17', 'S19', 'T16', 'S18', 'S17', 'S16', 'T15',
  'S15', 'S14', 'S13', 'S12', 'S11', 'S10', 'S9', 'S8', 'S7', 'S6', 'S5', 'S4', 'S3', 'S2', 'S1',
  'T14', 'T13', 'T12', 'T11', 'T10', '25', 'Bull', 'T9', 'T8', 'T7', 'T6', 'T5', 'T4', 'T3', 'T2', 'T1',
  ...ALL_DARTS.filter((d) => d.double && d.label !== 'Bull').map((d) => d.label)];

const byLabel = new Map(ALL_DARTS.map((d) => [d.label, d]));
const doubles = DOUBLE_PREF.map((l) => byLabel.get(l));
const setups = SETUP_PREF.map((l) => byLabel.get(l));
const rank = (list, label) => list.indexOf(label);

function better(a, b) {
  if (!b) return true;
  if (a.darts.length !== b.darts.length) return a.darts.length < b.darts.length;
  if (a.score.length !== b.score.length) return a.score.length < b.score.length;
  for (let i = 0; i < a.score.length; i++) if (a.score[i] !== b.score[i]) return a.score[i] < b.score[i];
  return false;
}

function computeRoute(remaining) {
  let best = null;
  const consider = (darts) => {
    const last = darts[darts.length - 1].label;
    // Bewertung: beliebte Vorbereitungs-Darts (T20, T19 ...) und ein beliebtes Ziel-Doppel.
    // Das Doppel zählt doppelt, damit z. B. 60 über S20 D20 statt T18 D3 geht.
    const setupRanks = darts.slice(0, -1).map((d) => rank(SETUP_PREF, d.label));
    const doubleRank = rank(DOUBLE_PREF, last);
    const score = [setupRanks.reduce((a, b) => a + b, 0) + 2 * doubleRank, ...setupRanks, doubleRank];
    const cand = { darts: darts.map((d) => d.label), score };
    if (better(cand, best)) best = cand;
  };
  for (const d of doubles) if (d.value === remaining) consider([d]);
  if (best) return best.darts;
  for (const a of setups) for (const d of doubles) if (a.value + d.value === remaining) consider([a, d]);
  if (best) return best.darts;
  for (const a of setups) for (const b of setups) {
    const rest = remaining - a.value - b.value;
    if (rest < 2) continue;
    for (const d of doubles) if (d.value === rest) consider([a, b, d]);
  }
  return best ? best.darts : null;
}

const TABLE = new Map();
for (let r = 2; r <= 170; r++) {
  if (isFinishable(r, true)) TABLE.set(r, computeRoute(r));
}

/**
 * Vorschlag für den Finish-Weg, z. B. ['T20', 'T20', 'Bull'].
 * dartsLeft begrenzt die Anzahl der Darts (Standard 3). null = kein Finish möglich.
 */
export function suggestCheckout(remaining, dartsLeft = 3) {
  const route = TABLE.get(remaining);
  if (!route || route.length > dartsLeft) return null;
  return [...route];
}
