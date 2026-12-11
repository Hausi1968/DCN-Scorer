// X01-Spiel: Aufnahmen, Bust, Double-Out, Legs, Sets, Anwurf, Undo.
// Der Zustand wird immer aus der Liste der Aufnahmen neu berechnet. So sind
// Rückgängig machen und Korrigieren früherer Aufnahmen einfach und sicher.
import { isValidVisitScore, isFinishable, minDartsToFinish } from './darts.js';

export const DEFAULT_CONFIG = Object.freeze({
  startScore: 501,
  doubleOut: true,
  doubleIn: false,
  legsBestOf: 5, // Best of X Legs pro Set
  setsBestOf: 1, // Best of Y Sets pro Spiel (1 = nur Legs)
});

const firstTo = (bestOf) => Math.floor(bestOf / 2) + 1;

export class InputError extends Error {}

/**
 * sides: [{ name, players: ['Name'] }, { name, players: [...] }]
 * Im Doppel hat eine Seite zwei Spieler. Wurfreihenfolge: Seite 1 Spieler 1,
 * Seite 2 Spieler 1, Seite 1 Spieler 2, Seite 2 Spieler 2, dann von vorn.
 * bullWinner: Index der Seite, die das Ausbullen gewonnen hat (wirft im 1. Leg zuerst).
 */
export function createGame({ sides, config = {}, bullWinner = 0 }) {
  if (!Array.isArray(sides) || sides.length !== 2) throw new InputError('Es braucht genau zwei Seiten.');
  for (const s of sides) {
    if (!s.players || s.players.length < 1 || s.players.length > 2) {
      throw new InputError('Jede Seite braucht einen oder zwei Spieler.');
    }
  }
  if (bullWinner !== 0 && bullWinner !== 1) throw new InputError('Ausbullen: Seite 0 oder 1.');
  return {
    sides: sides.map((s) => ({ name: s.name ?? s.players.join(' / '), players: [...s.players] })),
    config: { ...DEFAULT_CONFIG, ...config },
    bullWinner,
    visits: [],
  };
}

/**
 * Spielernamen einer Seite ändern (jederzeit, auch während des Spiels – Namen sind freiwillig).
 * Ist der Seitenname nur aus den Spielernamen gebildet (Einzelspiel), wird er mit angepasst.
 */
export function renamePlayers(game, side, names) {
  const old = game.sides[side];
  if (!old) throw new InputError('Diese Seite gibt es nicht.');
  if (!Array.isArray(names) || names.length !== old.players.length) throw new InputError('Anzahl der Spieler passt nicht.');
  const players = names.map((n, k) => String(n ?? '').trim().slice(0, 60) || old.players[k]);
  const autoName = old.name === old.players.join(' / ');
  const sides = game.sides.map((s, i) => (i === side ? { ...s, players, name: autoName ? players.join(' / ') : s.name } : s));
  return { ...game, sides };
}

/**
 * Wer beginnt ein Leg? Erstes Leg: Ausbullen, danach immer abwechselnd.
 * Wurde der Anwurf in einem Leg nachträglich geändert, wechselt es ab dort weiter ab.
 */
function legStarter(game, legNumber) {
  let starter = game.bullWinner;
  const overrides = game.starterOverrides ?? {};
  for (let n = 1; n <= legNumber; n++) {
    starter = overrides[n] ?? 1 - starter;
  }
  return starter;
}

/**
 * Anwurf im laufenden Leg tauschen (z. B. falsch ausgebullt).
 * Die Aufnahmen dieses Legs werden dabei dem jeweils anderen Spieler zugeordnet.
 */
export function swapStarter(game) {
  const state = computeState(game);
  if (state.finished) throw new InputError('Spiel ist beendet.');
  const legIndex = state.legs.length;
  const current = state.currentLeg.starter;
  const next = legIndex === 0
    ? { ...game, bullWinner: 1 - game.bullWinner }
    : { ...game, starterOverrides: { ...(game.starterOverrides ?? {}), [legIndex]: 1 - current } };
  computeState(next); // prüft, ob die Aufnahmen weiterhin gültig sind
  return next;
}

/** Berechnet den kompletten Zustand aus den Aufnahmen. */
export function computeState(game) {
  const { config, sides } = game;
  const legsToWinSet = firstTo(config.legsBestOf);
  const setsToWin = firstTo(config.setsBestOf);
  const sets = [0, 0];
  const legsInSet = [0, 0];
  const legsTotal = [0, 0];
  const legs = [];
  let legNumber = 0;
  let leg = newLeg(game, legNumber);
  let winner = null;

  for (let i = 0; i < game.visits.length; i++) {
    const v = game.visits[i];
    if (winner !== null) throw new InputError('Spiel ist schon beendet.');
    const side = leg.toThrow;
    const before = leg.remaining[side];
    const record = applyVisit(config, before, v, i);
    record.side = side;
    record.player = leg.playerIdx[side];
    record.playerName = sides[side].players[record.player];
    leg.visits.push(record);
    leg.remaining[side] = record.remainingAfter;
    leg.playerIdx[side] = (leg.playerIdx[side] + 1) % sides[side].players.length;
    leg.toThrow = 1 - side;

    if (record.checkout) {
      leg.winner = side;
      legs.push(leg);
      legsInSet[side]++;
      legsTotal[side]++;
      if (legsInSet[side] >= legsToWinSet) {
        sets[side]++;
        legsInSet[0] = 0;
        legsInSet[1] = 0;
        if (sets[side] >= setsToWin) winner = side;
      }
      legNumber++;
      leg = newLeg(game, legNumber);
    }
  }
  const current = winner === null ? leg : null;
  return {
    legs,
    currentLeg: current,
    sets,
    legsInSet,
    legsTotal,
    winner,
    finished: winner !== null,
    toThrow: current ? current.toThrow : null,
    playerToThrow: current ? sides[current.toThrow].players[current.playerIdx[current.toThrow]] : null,
    remaining: current ? [...current.remaining] : null,
  };
}

function newLeg(game, legNumber) {
  const starter = legStarter(game, legNumber);
  return {
    number: legNumber + 1,
    starter,
    toThrow: starter,
    playerIdx: [0, 0],
    remaining: [game.config.startScore, game.config.startScore],
    visits: [],
    winner: null,
  };
}

function applyVisit(config, before, v, index) {
  const score = v.score;
  if (!isValidVisitScore(score)) throw new InputError(`Aufnahme ${index + 1}: ${score} ist keine gültige Punktzahl.`);
  const after = before - score;
  const rec = {
    index,
    score,
    remainingBefore: before,
    remainingAfter: after,
    darts: 3,
    dartsAtDouble: v.dartsAtDouble ?? null,
    bust: false,
    checkout: false,
  };
  const minAfter = config.doubleOut ? 2 : 1;
  if (after === 0) {
    if (!isFinishable(before, config.doubleOut)) {
      throw new InputError(`Rest ${before} ist nicht in einer Aufnahme auszumachen.`);
    }
    const need = minDartsToFinish(before, config.doubleOut);
    const used = v.darts ?? need;
    if (!Number.isInteger(used) || used < need || used > 3) {
      throw new InputError(`Für ${before} braucht man mindestens ${need} Dart(s).`);
    }
    rec.darts = used;
    rec.checkout = true;
    if (config.doubleOut && rec.dartsAtDouble !== null && (rec.dartsAtDouble < 1 || rec.dartsAtDouble > used)) {
      throw new InputError('Darts aufs Doppel passen nicht zur Dart-Anzahl.');
    }
  } else if (after < minAfter) {
    rec.bust = true;
    rec.remainingAfter = before;
  }
  if (rec.dartsAtDouble !== null && (rec.dartsAtDouble < 0 || rec.dartsAtDouble > 3)) {
    throw new InputError('Darts aufs Doppel: 0 bis 3.');
  }
  return rec;
}

/** Was würde die Eingabe bewirken? Für Rückfragen in der Oberfläche (Checkout, Bust). */
export function previewVisit(game, score) {
  const state = computeState(game);
  if (state.finished) return { error: 'Spiel ist beendet.' };
  if (!isValidVisitScore(score)) return { error: `${score} ist keine gültige Punktzahl.` };
  const before = state.remaining[state.toThrow];
  const after = before - score;
  const minAfter = game.config.doubleOut ? 2 : 1;
  if (after === 0) {
    if (!isFinishable(before, game.config.doubleOut)) return { error: `${before} ist nicht auszumachen.` };
    return { checkout: true, minDarts: minDartsToFinish(before, game.config.doubleOut), remainingBefore: before };
  }
  if (after < minAfter) return { bust: true, remainingBefore: before };
  return { remainingBefore: before, remainingAfter: after };
}

/** Aufnahme eintragen. Gibt ein neues Spielobjekt zurück; bei ungültiger Eingabe InputError. */
export function addVisit(game, visit) {
  const next = { ...game, visits: [...game.visits, normalize(visit)] };
  computeState(next); // prüft
  return next;
}

/** Letzte Aufnahme zurücknehmen. */
export function undo(game) {
  if (game.visits.length === 0) return game;
  return { ...game, visits: game.visits.slice(0, -1) };
}

/** Eine frühere Aufnahme ändern; der Rest wird neu berechnet. */
export function editVisit(game, index, visit) {
  if (index < 0 || index >= game.visits.length) throw new InputError('Diese Aufnahme gibt es nicht.');
  const visits = [...game.visits];
  visits[index] = normalize(visit);
  const next = { ...game, visits };
  computeState(next);
  return next;
}

/** Anwurf (Ausbullen) oder Spieler nachträglich ändern. */
export function editSetup(game, { bullWinner, sides }) {
  const next = { ...game };
  if (bullWinner !== undefined) next.bullWinner = bullWinner;
  if (sides) next.sides = sides.map((s) => ({ name: s.name ?? s.players.join(' / '), players: [...s.players] }));
  computeState(next);
  return next;
}

function normalize(v) {
  if (typeof v === 'number') return { score: v };
  return { score: v.score, darts: v.darts, dartsAtDouble: v.dartsAtDouble };
}
