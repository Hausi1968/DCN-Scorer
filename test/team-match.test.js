import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTeamMatch, startTeamGame, updateTeamGame, teamMatchResult, TEMPLATES } from '../src/core/team-match.js';
import { addVisit, computeState, InputError } from '../src/core/x01.js';

// Spielt ein Spiel so, dass `winnerSide` 3:legsLoser gewinnt.
function playGame(game, winnerSide, legsLoser = 0) {
  let g = game;
  const winLeg = (side) => {
    // Gewinner wirft 180, 180, 141 Checkout; Verlierer wirft 0.
    const target = [180, 180, { score: 141, darts: 3, dartsAtDouble: 1 }];
    const before = computeState(g).legsTotal[side];
    let i = 0;
    while (computeState(g).legsTotal[side] === before) {
      const s = computeState(g);
      g = addVisit(g, s.toThrow === side ? target[i++] : 0);
    }
  };
  for (let l = 0; l < legsLoser; l++) winLeg(1 - winnerSide);
  for (let l = 0; l < 3; l++) winLeg(winnerSide);
  return g;
}

test('DKV-Vorlage: 4 Einzel, 2 Doppel, 4 Einzel, Best of 5, 501 Double-Out', () => {
  const t = TEMPLATES.dkv;
  assert.deepEqual(t.games.map((g) => g.type), [
    'single', 'single', 'single', 'single', 'double', 'double', 'single', 'single', 'single', 'single',
  ]);
  assert.equal(t.gameConfig.legsBestOf, 5);
  assert.equal(t.gameConfig.startScore, 501);
  assert.equal(t.gameConfig.doubleOut, true);
});

test('Doppel braucht zwei Spieler je Seite', () => {
  const m = createTeamMatch({ home: { club: 'DC Neuwerk' }, away: { club: 'Gast' } });
  assert.throws(() => startTeamGame(m, 4, { homePlayers: ['A'], awayPlayers: ['B'], bullWinner: 0 }), InputError);
});

test('Begegnung 5:5 endet unentschieden, Legs werden summiert', () => {
  let m = createTeamMatch({ home: { club: 'DC Neuwerk' }, away: { club: 'Gast' } });
  m.games.forEach((slot, i) => {
    const n = slot.type === 'double' ? 2 : 1;
    m = startTeamGame(m, i, {
      homePlayers: Array.from({ length: n }, (_, k) => `H${i}${k}`),
      awayPlayers: Array.from({ length: n }, (_, k) => `G${i}${k}`),
      bullWinner: i % 2,
    });
    const winner = i < 5 ? 0 : 1;
    m = updateTeamGame(m, i, playGame(m.games[i].game, winner, 1));
  });
  const r = teamMatchResult(m);
  assert.deepEqual(r.points, [5, 5]);
  assert.deepEqual(r.legs, [20, 20]);
  assert.equal(r.finished, true);
  assert.equal(r.result, 'draw');
});

test('Begegnung mit 6:4 hat einen Sieger', () => {
  let m = createTeamMatch({ home: { club: 'DC Neuwerk' }, away: { club: 'Gast' } });
  m.games.forEach((slot, i) => {
    const n = slot.type === 'double' ? 2 : 1;
    m = startTeamGame(m, i, {
      homePlayers: Array.from({ length: n }, (_, k) => `H${i}${k}`),
      awayPlayers: Array.from({ length: n }, (_, k) => `G${i}${k}`),
      bullWinner: 0,
    });
    m = updateTeamGame(m, i, playGame(m.games[i].game, i < 6 ? 0 : 1));
  });
  const r = teamMatchResult(m);
  assert.deepEqual(r.points, [6, 4]);
  assert.equal(r.result, 'home');
});

test('Laufende Begegnung ist noch nicht beendet', () => {
  let m = createTeamMatch({ home: { club: 'A' }, away: { club: 'B' } });
  m = startTeamGame(m, 0, { homePlayers: ['x'], awayPlayers: ['y'], bullWinner: 0 });
  const r = teamMatchResult(m);
  assert.equal(r.finished, false);
  assert.equal(r.games[0].status, 'läuft');
  assert.equal(r.games[1].status, 'offen');
});

test('Blöcke 4-2-4 und vorgemerkte Aufstellung mit Anwurf', async () => {
  const { createTeamMatch, matchBlocks, setLineup, startTeamGame } = await import('../src/core/team-match.js');
  let m = createTeamMatch({ home: { club: 'H' }, away: { club: 'G' } });
  const b = matchBlocks(m);
  assert.deepEqual(b.map((x) => [x.type, x.games.length, x.label]), [
    ['single', 4, 'Einzel 1 – 4'], ['double', 2, 'Doppel 1 – 2'], ['single', 4, 'Einzel 5 – 8'],
  ]);
  m = setLineup(m, 4, { homePlayers: ['A', 'B'], awayPlayers: ['C', 'D'], starter: 1 });
  assert.equal(m.games[4].starter, 1);
  m = startTeamGame(m, 4, { homePlayers: ['A', 'B'], awayPlayers: ['C', 'D'], bullWinner: 1 });
  assert.throws(() => setLineup(m, 4, { homePlayers: ['X', 'Y'], awayPlayers: ['C', 'D'] }), /läuft schon/);
});

test('doppelte Namen im Block werden erkannt, leere ignoriert', async () => {
  const { blockDuplicates, createTeamMatch, setLineup, blockEntries } = await import('../src/core/team-match.js');
  assert.deepEqual(blockDuplicates([
    { label: 'Einzel 1', homePlayers: ['Anna'], awayPlayers: ['X'] },
    { label: 'Einzel 2', homePlayers: [''], awayPlayers: ['x '] },
    { label: 'Einzel 3', homePlayers: [' anna'], awayPlayers: ['Y'] },
  ]).length, 2);
  // Gleicher Name bei Heim und Gast ist erlaubt (verschiedene Mannschaften).
  assert.deepEqual(blockDuplicates([{ label: 'Doppel 1', homePlayers: ['A', 'B'], awayPlayers: ['A', 'C'] }]), []);
  let m = createTeamMatch({ home: { club: 'H' }, away: { club: 'G' } });
  m = setLineup(m, 0, { homePlayers: ['Anna'], awayPlayers: ['X'] });
  m = setLineup(m, 6, { homePlayers: ['Anna'], awayPlayers: ['X'] }); // anderer Block: erlaubt
  assert.deepEqual(blockDuplicates([...blockEntries(m, 1), { label: 'Einzel 2', homePlayers: ['Anna'], awayPlayers: ['Z'] }]).length, 1);
});
