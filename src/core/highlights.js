// Bestleistungen: 180er, High Finishes und Short Legs – mit Spieler, Leg und (bei Begegnungen) Spiel.
import { computeState } from './x01.js';

export const HIGHLIGHT_LABELS = Object.freeze({ '180': '180er', highFinish: 'High Finish', shortLeg: 'Short Leg' });

/**
 * Bestleistungen eines Spiels.
 * highFinishFrom: Checkouts ab diesem Rest zählen als High Finish.
 * shortLegDarts: gewonnene Legs mit höchstens so vielen Darts zählen als Short Leg.
 */
export function gameHighlights(stateOrGame, { highFinishFrom = 100, shortLegDarts = 18 } = {}) {
  const state = stateOrGame.visits ? computeState(stateOrGame) : stateOrGame;
  const legs = [...state.legs, ...(state.currentLeg ? [state.currentLeg] : [])];
  const out = [];
  legs.forEach((leg, li) => {
    const darts = [0, 0];
    for (const v of leg.visits) {
      darts[v.side] += v.darts;
      if (!v.bust && v.score === 180) out.push({ type: '180', side: v.side, player: v.playerName, value: 180, leg: li + 1 });
      if (v.checkout && v.remainingBefore >= highFinishFrom) {
        out.push({ type: 'highFinish', side: v.side, player: v.playerName, value: v.remainingBefore, leg: li + 1 });
      }
      if (v.checkout && darts[v.side] <= shortLegDarts) {
        out.push({ type: 'shortLeg', side: v.side, player: v.playerName, value: darts[v.side], leg: li + 1 });
      }
    }
  });
  return out;
}

/** Bestleistungen einer Begegnung, getrennt nach Mannschaft (0 = Heim, 1 = Gast), jeweils mit Spiel. */
export function teamMatchHighlights(match, opts = {}) {
  const bySide = [[], []];
  match.games.forEach((slot, gi) => {
    if (!slot.game) return;
    for (const hl of gameHighlights(slot.game, opts)) bySide[hl.side].push({ ...hl, game: slot.label, gameIndex: gi });
  });
  return bySide;
}

/** Kurzer Text, z. B. "High Finish 121" oder "Short Leg 15 Darts". */
export function describeHighlight(hl) {
  if (hl.type === '180') return '180';
  if (hl.type === 'highFinish') return `High Finish ${hl.value}`;
  return `Short Leg ${hl.value} Darts`;
}
