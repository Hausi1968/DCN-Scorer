// Mannschaftsbegegnung nach Vorlage (z. B. DKV): mehrere Einzel und Doppel,
// Punkte pro gewonnenem Spiel, Leg-Summe als Zusatzinfo.
import { createGame, computeState, InputError } from './x01.js';

export const TEMPLATES = Object.freeze({
  dkv: Object.freeze({
    id: 'dkv',
    name: 'DKV Liga',
    gameConfig: Object.freeze({ startScore: 501, doubleOut: true, doubleIn: false, legsBestOf: 5, setsBestOf: 1 }),
    pointsPerWin: 1,
    games: Object.freeze([
      { type: 'single', label: 'Einzel 1' },
      { type: 'single', label: 'Einzel 2' },
      { type: 'single', label: 'Einzel 3' },
      { type: 'single', label: 'Einzel 4' },
      { type: 'double', label: 'Doppel 1' },
      { type: 'double', label: 'Doppel 2' },
      { type: 'single', label: 'Einzel 5' },
      { type: 'single', label: 'Einzel 6' },
      { type: 'single', label: 'Einzel 7' },
      { type: 'single', label: 'Einzel 8' },
    ]),
  }),
});

/** Neue Begegnung. home/away: { club: 'Vereinsname' } */
export function createTeamMatch({ template = TEMPLATES.dkv, home, away }) {
  return {
    template,
    home: { club: home.club },
    away: { club: away.club },
    games: template.games.map((g) => ({ ...g, homePlayers: null, awayPlayers: null, game: null })),
  };
}

/** Spieler für ein Spiel festlegen und das Spiel starten (nach dem Ausbullen). */
export function startTeamGame(match, gameIndex, { homePlayers, awayPlayers, bullWinner }) {
  const slot = match.games[gameIndex];
  if (!slot) throw new InputError('Dieses Spiel gibt es nicht.');
  const need = slot.type === 'double' ? 2 : 1;
  if (homePlayers.length !== need || awayPlayers.length !== need) {
    throw new InputError(`${slot.label}: je Seite ${need} Spieler.`);
  }
  const game = createGame({
    sides: [
      { name: match.home.club, players: homePlayers },
      { name: match.away.club, players: awayPlayers },
    ],
    config: match.template.gameConfig,
    bullWinner,
  });
  const games = match.games.map((g, i) => (i === gameIndex ? { ...g, homePlayers, awayPlayers, game } : g));
  return { ...match, games };
}

/**
 * Blöcke der Begegnung: aufeinanderfolgende Spiele gleicher Art (DKV: 4 Einzel, 2 Doppel, 4 Einzel).
 * So werden die Paarungen auch angesagt und eingetragen.
 */
export function matchBlocks(match) {
  const blocks = [];
  match.games.forEach((g, i) => {
    const last = blocks.at(-1);
    if (last && last.type === g.type) last.games.push(i);
    else blocks.push({ type: g.type, games: [i] });
  });
  return blocks.map((b) => {
    const first = match.games[b.games[0]].label;
    const lastLabel = match.games[b.games.at(-1)].label;
    return { ...b, label: b.games.length > 1 ? `${first} – ${lastLabel.replace(/^\D+/, '')}` : first };
  });
}

/**
 * Aufstellung für ein noch nicht begonnenes Spiel vormerken.
 * starter: 0 = Heim hat Anwurf, 1 = Gast, null = Ausbullen beim Start.
 */
export function setLineup(match, gameIndex, { homePlayers, awayPlayers, starter = null }) {
  const slot = match.games[gameIndex];
  if (!slot) throw new InputError('Dieses Spiel gibt es nicht.');
  if (slot.game) throw new InputError(`${slot.label} läuft schon – Aufstellung nicht mehr änderbar.`);
  if (starter !== null && starter !== 0 && starter !== 1) throw new InputError('Anwurf: Heim, Gast oder Ausbullen.');
  const games = match.games.map((g, i) => (i === gameIndex
    ? { ...g, homePlayers: [...homePlayers], awayPlayers: [...awayPlayers], starter }
    : g));
  return { ...match, games };
}

/**
 * Doppelte Spieler in einem Block finden: Pro Mannschaft darf ein Name im Block nur einmal vorkommen
 * (4 Einzel: jeder Spieler einmal; 2 Doppel: jeder Spieler in einem Doppel).
 * entries: [{ label, homePlayers, awayPlayers }] – leere Namen werden ignoriert.
 * Liefert Hinweistexte, leer = alles in Ordnung.
 */
export function blockDuplicates(entries) {
  const msgs = [];
  for (const [side, key] of [['Heim', 'homePlayers'], ['Gast', 'awayPlayers']]) {
    const seen = new Map();
    for (const e of entries) {
      for (const raw of e[key] ?? []) {
        const name = String(raw ?? '').trim();
        if (!name) continue;
        const k = name.toLowerCase().replace(/\s+/g, ' ');
        if (seen.has(k)) msgs.push(`${side}: „${name}“ steht in ${seen.get(k)} und in ${e.label}.`);
        else seen.set(k, e.label);
      }
    }
  }
  return msgs;
}

/** Bisherige Aufstellung eines Blocks (ohne das Spiel gameIndex). */
export function blockEntries(match, gameIndex) {
  const block = matchBlocks(match).find((b) => b.games.includes(gameIndex));
  return block.games.filter((i) => i !== gameIndex).map((i) => ({
    label: match.games[i].label, homePlayers: match.games[i].homePlayers, awayPlayers: match.games[i].awayPlayers,
  }));
}

/** Anwurf im 1. Leg für ein noch nicht begonnenes Spiel festlegen (0 = Heim, 1 = Gast). */
export function setStarter(match, gameIndex, starter) {
  const slot = match.games[gameIndex];
  if (!slot) throw new InputError('Dieses Spiel gibt es nicht.');
  if (slot.game) throw new InputError(`${slot.label} läuft schon.`);
  if (starter !== 0 && starter !== 1) throw new InputError('Anwurf: Heim oder Gast.');
  return { ...match, games: match.games.map((g, i) => (i === gameIndex ? { ...g, starter } : g)) };
}

/** Den Spielstand eines Spiels der Begegnung ersetzen (nach jeder Aufnahme). */
export function updateTeamGame(match, gameIndex, game) {
  const games = match.games.map((g, i) => (i === gameIndex ? { ...g, game } : g));
  return { ...match, games };
}

/** Gesamtstand: Punkte, Legs, Ergebnis. */
export function teamMatchResult(match) {
  const points = [0, 0];
  const legs = [0, 0];
  let finishedGames = 0;
  const games = match.games.map((slot) => {
    if (!slot.game) return { label: slot.label, status: 'offen' };
    const s = computeState(slot.game);
    legs[0] += s.legsTotal[0];
    legs[1] += s.legsTotal[1];
    if (s.finished) {
      points[s.winner] += match.template.pointsPerWin;
      finishedGames++;
    }
    return {
      label: slot.label,
      status: s.finished ? 'beendet' : 'läuft',
      legs: [...s.legsTotal],
      winner: s.winner,
    };
  });
  const allDone = finishedGames === match.games.length;
  let result = null;
  if (allDone) result = points[0] > points[1] ? 'home' : points[1] > points[0] ? 'away' : 'draw';
  return { points, legs, games, finished: allDone, result };
}
