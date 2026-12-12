import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRosterRows, parseCsv, mergeRoster, emptyRoster, playersOfClub } from '../src/core/roster.js';

test('Excel-Zeilen mit Vorname/Nachname und Mannschaft', () => {
  const r = parseRosterRows([
    ['Verein', 'Mannschaft', 'Vorname', 'Nachname'],
    ['1.DC Neuwerk 1986 e.V.', 'C2', 'Karsten', 'Hausmann'],
    ['1.DC Neuwerk 1986 e.V.', 'E1', 'Max', 'Muster'],
    [null, null, null, null],
    ['1. Pusemuckel', null, 'Erika', 'Beispiel'],
  ]);
  assert.deepEqual(r.warnings, []);
  assert.deepEqual(r.clubs, [{ name: '1.DC Neuwerk 1986 e.V.', teams: ['C2', 'E1'] }, { name: '1. Pusemuckel', teams: [] }]);
  assert.deepEqual(r.players.map((p) => p.name), ['Karsten Hausmann', 'Max Muster', 'Erika Beispiel']);
});

test('fehlende Spalten werden gemeldet', () => {
  assert.match(parseRosterRows([['Name'], ['A']]).warnings[0], /Verein/);
});

test('CSV mit Semikolon und Anführungszeichen', () => {
  const rows = parseCsv('﻿Verein;Spieler\r\n"DC ""Pfeil"" e.V.";Anna\r\nDC Nord;Ben\r\n');
  const r = parseRosterRows(rows);
  assert.deepEqual(r.players, [{ name: 'Anna', club: 'DC "Pfeil" e.V.', team: '' }, { name: 'Ben', club: 'DC Nord', team: '' }]);
});

test('Zusammenführen ohne Dubletten', () => {
  const a = parseRosterRows([['Verein', 'Spieler'], ['DC Nord', 'Ben']]);
  const b = parseRosterRows([['Verein', 'Spieler'], ['dc nord', 'ben'], ['DC Nord', 'Carla']]);
  const { roster, added } = mergeRoster(mergeRoster(emptyRoster(), a).roster, b);
  assert.equal(added, 1);
  assert.deepEqual(playersOfClub(roster, 'DC NORD').map((p) => p.name), ['ben', 'Carla']);
  assert.equal(roster.clubs.length, 1);
});

test('Vereinsname wird tolerant verglichen', () => {
  const r = parseRosterRows([['Verein', 'Spieler'], ['1. DC Neuwerk 1986 eV', 'Anna']]);
  assert.equal(playersOfClub(r, '1.DC Neuwerk 1986 e.V.').length, 1);
});
