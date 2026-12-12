// Ergebnis-Übermittlung an die Homepage: baut aus einem Einzelspiel oder einer
// Begegnung die Daten, die an den PHP-Empfänger gehen. Nur beendete Spiele werden
// mitgeschickt (sie gelten als endgültig); eine Begegnung wird nach jedem Spiel
// komplett neu geschickt und auf der Homepage ersetzt.
import { computeState } from './x01.js';
import { computeStats } from './stats.js';
import { gameHighlights } from './highlights.js';
import { teamMatchResult } from './team-match.js';

export const PAYLOAD_VERSION = 1;

function gameSummary(game, label, type, opts) {
  const s = computeState(game);
  if (!s.finished) return null;
  const st = computeStats(s, opts).sides;
  const sideOut = (i) => ({
    name: game.sides[i].name ?? null,
    players: [...game.sides[i].players],
    legs: s.legsTotal[i],
    sets: s.sets[i],
    average: st[i].average,
    first9: st[i].first9,
    count180: st[i].count180,
    count140: st[i].count140,
    count100: st[i].count100,
    highFinish: st[i].highFinish,
    shortLegs: st[i].shortLegs,
    checkoutRate: st[i].checkoutRate,
  });
  return {
    label,
    type,
    config: { ...game.config },
    winner: s.winner,
    home: sideOut(0),
    away: sideOut(1),
    legs: s.legs.map((leg) => {
      const darts = [0, 0];
      let checkout = null;
      for (const v of leg.visits) {
        darts[v.side] += v.darts;
        if (v.checkout) checkout = v.remainingBefore;
      }
      return { winner: leg.winner, darts: darts[leg.winner], checkout };
    }),
    highlights: gameHighlights(s, opts).map(({ type: t, side, player, value, leg }) => ({ type: t, side, player, value, leg })),
  };
}

/**
 * Daten für die Homepage. Liefert null, solange noch kein Spiel beendet ist.
 * opts: { shortLegDarts, highFinishFrom, scorer (Name/Version des Programms) }
 */
export function buildUploadPayload(session, opts = {}) {
  if (!session?.id) return null;
  const o = { shortLegDarts: opts.shortLegDarts ?? 18, highFinishFrom: opts.highFinishFrom ?? 100 };
  const base = {
    version: PAYLOAD_VERSION,
    id: session.id,
    kind: session.kind,
    playedAt: session.startedAt ?? idToDate(session.id),
    updatedAt: session.updatedAt ?? new Date().toISOString(),
    scorer: opts.scorer ?? null,
  };
  if (session.kind === 'single') {
    const g = gameSummary(session.game, 'Einzelspiel', session.game.sides[0].players.length > 1 ? 'double' : 'single', o);
    if (!g) return null;
    return {
      ...base,
      home: { club: null, team: null }, away: { club: null, team: null },
      finished: true,
      result: g.winner === 0 ? 'home' : 'away',
      points: [g.winner === 0 ? 1 : 0, g.winner === 1 ? 1 : 0],
      legs: [g.home.legs, g.away.legs],
      games: [{ index: 0, ...g }],
    };
  }
  if (session.kind === 'match') {
    const m = session.match;
    const games = m.games
      .map((slot, index) => (slot.game ? { index, g: gameSummary(slot.game, slot.label, slot.type, o) } : null))
      .filter((x) => x?.g)
      .map(({ index, g }) => ({ index, ...g }));
    if (!games.length) return null;
    const r = teamMatchResult(m);
    // Nur beendete Spiele zählen; laufende werden nicht mitgeschickt.
    const points = [0, 0];
    const legs = [0, 0];
    for (const g of games) {
      points[g.winner] += m.template.pointsPerWin;
      legs[0] += g.home.legs;
      legs[1] += g.away.legs;
    }
    return {
      ...base,
      template: m.template.id,
      fixture: session.fixture ?? null,
      home: { club: m.home.club, team: session.fixture?.team ?? null },
      away: { club: m.away.club, team: null },
      gamesTotal: m.games.length,
      finished: r.finished,
      result: r.finished ? r.result : null,
      points,
      legs,
      games,
    };
  }
  return null;
}

/** Spiel-ID beginnt mit dem Zeitpunkt, z. B. 2026-12-11T15-02-00-123Z-liga */
function idToDate(id) {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z/.exec(id);
  return m ? `${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z` : null;
}

/** Fingerabdruck: ändert sich, wenn ein Spiel dazukommt oder ein beendetes Spiel korrigiert wurde. */
export function payloadFingerprint(p) {
  return p ? JSON.stringify([p.games, p.finished, p.home, p.away]) : null;
}
