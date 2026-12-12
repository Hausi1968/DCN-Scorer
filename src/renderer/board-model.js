// Baut aus dem Spielstand die Anzeige-Daten für Board und Zuschauerfenster.
import { computeState } from '../core/x01.js';
import { computeStats, STAT_LABELS } from '../core/stats.js';
import { suggestCheckout } from '../core/checkout.js';

export function formatStat(key, value) {
  if (value === null || value === undefined) return '–';
  if (key === 'checkoutRate') return `${value.toFixed(1).replace('.', ',')} %`;
  if (key === 'average' || key === 'first9') return value.toFixed(2).replace('.', ',');
  return String(value);
}

/** statKeys: welche Statistikwerte angezeigt werden. */
export function buildBoard(game, { statKeys = [], checkout = true, lastVisits = 4, shortLegDarts = 18 } = {}) {
  const state = computeState(game);
  const stats = computeStats(state, { shortLegDarts });
  const cfg = game.config;
  const current = state.currentLeg;
  // Ein neues Leg beginnt mit leerem Verlauf (das Ergebnis zeigt vorher das Leg-Popup).
  // Nur nach Spielende bleibt das letzte Leg sichtbar.
  const prev = state.legs.at(-1) ?? null;
  const showingPreviousLeg = Boolean(prev && !current);
  const leg = showingPreviousLeg ? prev : current;
  // Geworfene Darts im (angezeigten) Leg je Seite.
  const dartsInLeg = [0, 0];
  const pointsInLeg = [0, 0];
  if (leg) for (const v of leg.visits) { dartsInLeg[v.side] += v.darts; if (!v.bust) pointsInLeg[v.side] += v.score; }
  // 3-Dart-Average nur für das (angezeigte) Leg; null, solange in diesem Leg noch nicht geworfen wurde.
  const legAverage = (i) => (dartsInLeg[i] ? Math.round((pointsInLeg[i] / dartsInLeg[i]) * 300) / 100 : null);
  const sides = game.sides.map((side, i) => ({
    name: side.name,
    players: side.players,
    remaining: state.remaining ? state.remaining[i] : null,
    sets: state.sets[i],
    // Ohne Sets zählen alle Legs des Spiels, mit Sets nur die im laufenden Set.
    legs: cfg.setsBestOf > 1 ? state.legsInSet[i] : state.legsTotal[i],
    legsTotal: state.legsTotal[i],
    darts: dartsInLeg[i],
    // Letzte Aufnahmen dieser Seite im laufenden Leg, älteste zuerst.
    lastVisits: leg
      ? leg.visits.filter((v) => v.side === i).slice(-lastVisits).map((v) => ({ score: v.score, bust: v.bust }))
      : [],
    active: state.toThrow === i,
    winner: state.winner === i,
    starter: state.currentLeg ? state.currentLeg.starter === i : false,
    checkout:
      checkout && state.remaining && cfg.doubleOut ? suggestCheckout(state.remaining[i]) : null,
    stats: statKeys.map((k) => ({
      key: k, label: STAT_LABELS[k], value: formatStat(k, stats.sides[i][k]),
      ...(k === 'average' ? { legValue: formatStat(k, legAverage(i)) } : {}),
    })),
  }));
  return {
    sides,
    finished: state.finished,
    winner: state.winner,
    playerToThrow: state.playerToThrow,
    legNumber: current ? current.number : state.legs.length,
    showingPreviousLeg,
    shownLegNumber: leg ? leg.number : null,
    format: describeFormat(cfg),
    legVisits: leg ? leg.visits.map((v) => ({ index: v.index, side: v.side, player: v.playerName, score: v.score, bust: v.bust, remaining: v.remainingAfter, darts: v.darts })) : [],
    stats,
    state,
  };
}

export function describeFormat(cfg) {
  const parts = [`${cfg.startScore}`, cfg.doubleOut ? 'Double-Out' : 'Single-Out'];
  if (cfg.doubleIn) parts.push('Double-In');
  parts.push(`Best of ${cfg.legsBestOf} Legs`);
  if (cfg.setsBestOf > 1) parts.push(`Best of ${cfg.setsBestOf} Sets`);
  return parts.join(' · ');
}

/**
 * Zusammenfassung des zuletzt beendeten Legs für das Leg-Popup:
 * Gewinner, Checkout, Darts beider Seiten, Stand nach Legs (und Sets).
 */
export function legSummary(game) {
  const state = computeState(game);
  const leg = state.legs.at(-1);
  if (!leg) return null;
  const darts = [0, 0];
  for (const v of leg.visits) darts[v.side] += v.darts;
  const last = leg.visits.at(-1);
  const sets = game.config.setsBestOf > 1;
  return {
    legNumber: leg.number,
    winner: leg.winner,
    winnerName: game.sides[leg.winner].name,
    player: last.playerName,
    checkout: last.score,
    darts,
    names: game.sides.map((s) => s.name),
    legs: sets ? state.legsInSet : state.legsTotal,
    sets: sets ? state.sets : null,
    matchFinished: state.finished,
  };
}
