import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildUploadPayload, payloadFingerprint, teamFromRoster } from '../src/core/upload.js';
import { createTeamMatch, startTeamGame, updateTeamGame, TEMPLATES } from '../src/core/team-match.js';
import { createGame, addVisit, computeState } from '../src/core/x01.js';
import { createUploader } from '../src/main/uploader.js';

function play(game, winnerSide, legsLoser = 0) {
  let g = game;
  const winLeg = (side) => {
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

test('Einzelspiel: erst nach Spielende Daten, mit Legs, Average und 180ern', () => {
  const game = createGame({ sides: [{ players: ['Anna'] }, { players: ['Ben'] }], config: { legsBestOf: 5 } });
  const session = { id: '2026-12-11T15-02-00-123Z-spiel', kind: 'single', game };
  assert.equal(buildUploadPayload(session), null);
  session.game = play(game, 0, 2);
  const p = buildUploadPayload(session, { scorer: 'test' });
  assert.equal(p.playedAt, '2026-12-11T15:02:00.123Z');
  assert.deepEqual(p.legs, [3, 2]);
  assert.equal(p.result, 'home');
  assert.equal(p.games[0].home.players[0], 'Anna');
  assert.equal(p.games[0].home.count180, 6);
  assert.equal(p.games[0].legs.length, 5);
  assert.equal(p.games[0].legs[4].checkout, 141);
  assert.ok(p.games[0].highlights.some((h) => h.type === 'highFinish' && h.value === 141));
});

test('Begegnung: nur beendete Spiele, Punkte und Legs daraus', () => {
  let m = createTeamMatch({ template: TEMPLATES.dkv, home: { club: 'DC Neuwerk' }, away: { club: 'Gast' } });
  const session = { id: '2026-12-11T19-00-00-000Z-liga', kind: 'match', fixture: { team: 'C2' }, match: m };
  assert.equal(buildUploadPayload(session), null);
  m = startTeamGame(m, 0, { homePlayers: ['A'], awayPlayers: ['X'], bullWinner: 0 });
  m = updateTeamGame(m, 0, play(m.games[0].game, 1, 1));
  m = startTeamGame(m, 1, { homePlayers: ['B'], awayPlayers: ['Y'], bullWinner: 0 }); // läuft noch
  session.match = m;
  const p = buildUploadPayload(session);
  assert.equal(p.games.length, 1);
  assert.deepEqual(p.points, [0, 1]);
  assert.deepEqual(p.legs, [1, 3]);
  assert.equal(p.home.club, 'DC Neuwerk');
  assert.equal(p.home.team, 'C2');
  assert.equal(p.gamesTotal, 10);
  assert.equal(p.klasse, 'C2');
  // Eigener Verein als Gast: Klasse steht beim Gast
  const away = buildUploadPayload({ ...session, match: { ...m, home: { club: 'Gast' }, away: { club: 'DC Neuwerk' } } }, { ownClub: 'DC Neuwerk' });
  assert.equal(away.home.team, null);
  assert.equal(away.away.team, 'C2');
  assert.equal(p.finished, false);
  const fp = payloadFingerprint(p);
  assert.equal(fp, payloadFingerprint(buildUploadPayload(session)));
});

function memStore() {
  const d = new Map();
  return { load: (k) => structuredClone(d.get(k) ?? null), save: (k, v) => d.set(k, structuredClone(v)) };
}

test('Warteschlange: ohne Internet bleibt das Ergebnis liegen, später wird es geschickt', async () => {
  const store = memStore();
  let online = false;
  const sent = [];
  const fetchFn = async (url, init) => {
    if (!online) throw new Error('fetch failed');
    sent.push(JSON.parse(init.body));
    assert.equal(init.headers['X-DCN-Key'], 'geheim');
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };
  const up = createUploader({ store, getConfig: () => ({ enabled: true, url: 'https://x/api', key: 'geheim' }), fetchFn, retryMs: 600_000 });
  up.enqueue({ id: 'a', updatedAt: '1' });
  let st = await up.flush(); // wartet auf den laufenden Versuch
  assert.equal(st.pending, 1);
  assert.match(st.lastError.text, /Keine Verbindung/);
  up.enqueue({ id: 'a', updatedAt: '2' }); // neuerer Stand ersetzt den alten
  await up.flush();
  online = true;
  st = await up.flush();
  assert.equal(st.pending, 0);
  assert.equal(sent.at(-1).updatedAt, '2');
  up.stop();
});

test('Warteschlange: abgelehnte Daten blockieren nicht die übrigen', async () => {
  const store = memStore();
  const fetchFn = async (_u, init) => {
    const b = JSON.parse(init.body);
    return b.id === 'kaputt'
      ? { ok: false, status: 422, json: async () => ({ ok: false, error: 'Daten unvollständig' }) }
      : { ok: true, status: 200, json: async () => ({ ok: true }) };
  };
  const up = createUploader({ store, getConfig: () => ({ enabled: true, url: 'u', key: 'k' }), fetchFn, retryMs: 600_000 });
  store.save('upload-queue', { items: { kaputt: { id: 'kaputt' }, gut: { id: 'gut' } } });
  const st = await up.flush();
  assert.equal(st.pending, 0);
  assert.ok(store.load('upload-queue').failed.kaputt);
  up.stop();
});

test('Klasse ohne Spielplan: aus der Mannschaft der eingesetzten Spieler', () => {
  let m = createTeamMatch({ template: TEMPLATES.dkv, home: { club: 'Gast' }, away: { club: '1.DC Neuwerk 1986 e.V.' } });
  m = startTeamGame(m, 0, { homePlayers: ['X'], awayPlayers: ['Anna'], bullWinner: 0 });
  m = updateTeamGame(m, 0, play(m.games[0].game, 1));
  const roster = { players: [
    { name: 'Anna', club: '1.DC Neuwerk 1986 e.V.', team: 'E1' },
    { name: 'X', club: 'Gast', team: 'E2' },
    { name: 'Anna', club: 'Anderer', team: 'A1' },
  ] };
  const p = buildUploadPayload({ id: '2026-12-11T19-00-00-000Z-liga', kind: 'match', fixture: null, match: m },
    { teamOf: (club, names) => teamFromRoster(roster, club, names) });
  assert.equal(p.klasse, 'E1');
  assert.equal(p.away.team, 'E1');
  assert.equal(p.home.team, 'E2');
});
