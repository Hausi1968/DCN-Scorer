// Ergebnis-Übermittlung an die Homepage: baut aus einem Einzelspiel oder einer
// Begegnung die Daten, die an den PHP-Empfänger gehen. Nur beendete Spiele werden
// mitgeschickt (sie gelten als endgültig); eine Begegnung wird nach jedem Spiel
// komplett neu geschickt und auf der Homepage ersetzt.
import { computeState } from './x01.js';
import { computeStats } from './stats.js';
import { gameHighlights } from './highlights.js';
import { teamMatchResult } from './team-match.js';

export const PAYLOAD_VERSION = 1;
export const OWN_CLUB = '1.DC Neuwerk 1986 e.V.';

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
    // Klasse = Mannschaft (z. B. C2/E1) der eigenen Seite – die kann auch Gast sein.
    // Zuerst aus dem Spielplan, sonst aus der Spielerliste (Spalte Mannschaft der eingesetzten Spieler).
    const norm = (c) => String(c ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
    const own = norm(opts.ownClub ?? OWN_CLUB);
    const ownSide = norm(m.away.club) === own && norm(m.home.club) !== own ? 1 : 0;
    const used = [new Set(), new Set()];
    for (const slot of m.games) {
      for (const n of slot.homePlayers ?? []) if (n) used[0].add(n);
      for (const n of slot.awayPlayers ?? []) if (n) used[1].add(n);
    }
    const teams = [0, 1].map((i) => {
      if (i === ownSide && session.fixture?.team) return session.fixture.team;
      return opts.teamOf ? opts.teamOf(i === 0 ? m.home.club : m.away.club, [...used[i]]) || null : null;
    });
    const klasse = teams[ownSide];
    return {
      ...base,
      template: m.template.id,
      fixture: session.fixture ?? null,
      klasse,
      home: { club: m.home.club, team: teams[0] },
      away: { club: m.away.club, team: teams[1] },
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

/**
 * Mannschaft eines Vereins aus der Spielerliste: die häufigste Mannschaft der eingesetzten Spieler.
 * roster: { players: [{ name, club, team }] }
 */
export function teamFromRoster(roster, club, names) {
  const key = (x) => String(x ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
  const wanted = new Set(names.map(key));
  const count = new Map();
  for (const p of roster?.players ?? []) {
    if (!p.team || key(p.club) !== key(club) || !wanted.has(key(p.name))) continue;
    count.set(p.team, (count.get(p.team) ?? 0) + 1);
  }
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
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
