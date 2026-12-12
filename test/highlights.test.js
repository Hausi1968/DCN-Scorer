import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, addVisit } from '../src/core/x01.js';
import { gameHighlights, teamMatchHighlights } from '../src/core/highlights.js';
import { createTeamMatch, startTeamGame, updateTeamGame } from '../src/core/team-match.js';

const play = (g, list) => list.reduce((acc, v) => addVisit(acc, typeof v === 'number' ? { score: v } : v), g);

test('180, High Finish und Short Leg werden mit Spieler und Leg erkannt', () => {
  let g = createGame({ sides: [{ players: ['Anna'] }, { players: ['Ben'] }], config: { startScore: 501, legsBestOf: 3 }, bullWinner: 0 });
  // Anna: 180, 180, 141 Checkout in 9 Darts
  g = play(g, [180, 60, 180, 60, { score: 141, darts: 3, dartsAtDouble: 1 }]);
  const hl = gameHighlights(g);
  assert.deepEqual(hl.map((x) => [x.type, x.player, x.value, x.leg]), [
    ['180', 'Anna', 180, 1], ['180', 'Anna', 180, 1], ['highFinish', 'Anna', 141, 1], ['shortLeg', 'Anna', 9, 1],
  ]);
});

test('Begegnung: Bestleistungen je Mannschaft mit Spielbezeichnung', () => {
  let m = createTeamMatch({ home: { club: 'Heim' }, away: { club: 'Gast' } });
  m = startTeamGame(m, 2, { homePlayers: ['H3'], awayPlayers: ['G3'], bullWinner: 1 });
  let g = m.games[2].game;
  g = play(g, [180, 100]);
  m = updateTeamGame(m, 2, g);
  const [home, away] = teamMatchHighlights(m);
  assert.equal(home.length, 0);
  assert.deepEqual(away.map((x) => [x.type, x.player, x.game]), [['180', 'G3', 'Einzel 3']]);
});
