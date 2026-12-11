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
