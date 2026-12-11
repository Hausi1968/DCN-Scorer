// Statistik aus einem X01-Spielzustand (computeState).

export const STAT_KEYS = Object.freeze([
  'average', 'first9', 'count180', 'count140', 'count100', 'highFinish', 'shortLegs', 'checkoutRate',
]);

export const STAT_LABELS = Object.freeze({
  average: '3-Dart-Average',
  first9: 'First-9-Average',
  count180: '180er',
  count140: '140+',
  count100: '100+',
  highFinish: 'Höchstes Finish',
  shortLegs: 'Short Legs',
  checkoutRate: 'Doppelquote',
});

/**
 * Statistik pro Seite (Index 0/1) und pro Spieler.
 * shortLegDarts: Legs, die mit höchstens so vielen Darts gewonnen wurden, zählen als Short Leg.
 */
export function computeStats(state, { shortLegDarts = 18 } = {}) {
  const legs = [...state.legs, ...(state.currentLeg ? [state.currentLeg] : [])];
  const bySide = [empty(), empty()];
  const byPlayer = new Map();

  for (const leg of legs) {
    const dartsInLeg = [0, 0];
    const visitNo = [0, 0];
    for (const v of leg.visits) {
      const key = `${v.side}:${v.playerName}`;
      if (!byPlayer.has(key)) byPlayer.set(key, { side: v.side, name: v.playerName, ...empty() });
      const p = byPlayer.get(key);
      const points = v.bust ? 0 : v.score;
      visitNo[v.side]++;
      dartsInLeg[v.side] += v.darts;
      for (const t of [bySide[v.side], p]) {
        t.points += points;
        t.darts += v.darts;
        if (visitNo[v.side] <= 3) { t.f9Points += points; t.f9Darts += v.darts; }
        if (!v.bust) {
          if (v.score === 180) t.count180++;
          else if (v.score >= 140) t.count140++;
          else if (v.score >= 100) t.count100++;
        }
        if (v.dartsAtDouble) t.dartsAtDouble += v.dartsAtDouble;
        if (v.checkout) {
          t.checkouts++;
          t.highFinish = Math.max(t.highFinish, v.remainingBefore);
        }
      }
    }
    if (leg.winner !== null && dartsInLeg[leg.winner] <= shortLegDarts) {
      bySide[leg.winner].shortLegs++;
      bySide[leg.winner].shortLegList.push(dartsInLeg[leg.winner]);
    }
  }
  return { sides: bySide.map(finish), players: [...byPlayer.values()].map(finish) };
}

function empty() {
  return {
    points: 0, darts: 0, f9Points: 0, f9Darts: 0,
    count180: 0, count140: 0, count100: 0,
    highFinish: 0, checkouts: 0, dartsAtDouble: 0,
    shortLegs: 0, shortLegList: [],
  };
}

const round2 = (x) => Math.round(x * 100) / 100;

function finish(t) {
  return {
    ...t,
    average: t.darts ? round2((t.points / t.darts) * 3) : 0,
    first9: t.f9Darts ? round2((t.f9Points / t.f9Darts) * 3) : 0,
    // Doppelquote in Prozent; null, solange keine Darts aufs Doppel erfasst sind.
    checkoutRate: t.dartsAtDouble ? round2((t.checkouts / t.dartsAtDouble) * 100) : null,
  };
}
