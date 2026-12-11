// Grundlegende Dart-Regeln: gültige Aufnahmen, mögliche Finishes, minimale Dart-Anzahl.

/** Punktzahlen, die mit drei Darts nicht zu erreichen sind. */
export const IMPOSSIBLE_VISITS = new Set([163, 166, 169, 172, 173, 175, 176, 178, 179]);

/** Reste über 2 bis 170, die mit Double-Out nicht in einer Aufnahme auszumachen sind. */
export const BOGEY_FINISHES = new Set([159, 162, 163, 165, 166, 168, 169]);

export function isValidVisitScore(score) {
  return Number.isInteger(score) && score >= 0 && score <= 180 && !IMPOSSIBLE_VISITS.has(score);
}

/** Kann der Rest in einer Aufnahme ausgemacht werden? */
export function isFinishable(remaining, doubleOut = true) {
  if (!Number.isInteger(remaining) || remaining < 1) return false;
  if (!doubleOut) return remaining <= 180 && !IMPOSSIBLE_VISITS.has(remaining);
  return remaining >= 2 && remaining <= 170 && !BOGEY_FINISHES.has(remaining);
}

/** Alle Einzelwürfe mit Wert. */
export const ALL_DARTS = (() => {
  const list = [];
  for (let n = 1; n <= 20; n++) {
    list.push({ label: `S${n}`, value: n, double: false });
    list.push({ label: `D${n}`, value: 2 * n, double: true });
    list.push({ label: `T${n}`, value: 3 * n, double: false });
  }
  list.push({ label: '25', value: 25, double: false });
  list.push({ label: 'Bull', value: 50, double: true });
  return list;
})();

/** Wie viele Darts sind mindestens nötig, um den Rest auszumachen? null = nicht möglich. */
export function minDartsToFinish(remaining, doubleOut = true) {
  if (!isFinishable(remaining, doubleOut)) return null;
  const finishers = doubleOut ? ALL_DARTS.filter((d) => d.double) : ALL_DARTS;
  const values = new Set(ALL_DARTS.map((d) => d.value));
  const finishValues = new Set(finishers.map((d) => d.value));
  if (finishValues.has(remaining)) return 1;
  for (const a of values) if (finishValues.has(remaining - a)) return 2;
  return 3;
}

/** Ab welchem Rest wird nach Darts aufs Doppel gefragt (Standard). */
export const DEFAULT_DOUBLE_QUERY_FROM = 50;

/** Konnte in dieser Aufnahme überhaupt ein Doppel geworfen werden, das das Leg beendet? */
export function couldAttemptDouble(remainingBefore, doubleOut = true) {
  if (!doubleOut) return false;
  return remainingBefore <= 170 && isFinishable(remainingBefore, true);
}
