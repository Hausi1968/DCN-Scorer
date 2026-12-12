// Spieler- und Vereinsliste: Einlesen aus Excel-/CSV-Zeilen, Zusammenführen, Abfragen.
// Erwartete Spalten (Kopfzeile, Groß-/Kleinschreibung egal):
//   Verein | Mannschaft (optional) | Spieler  – oder statt Spieler: Vorname + Nachname

const COLS = {
  club: ['verein', 'club', 'vereinsname'],
  team: ['mannschaft', 'team', 'klasse'],
  name: ['spieler', 'name', 'spielername'],
  first: ['vorname'],
  last: ['nachname', 'familienname'],
};

const clean = (v) => (v === null || v === undefined ? '' : String(v).replace(/\s+/g, ' ').trim());
const norm = (v) => clean(v).toLowerCase();

export function emptyRoster() {
  return { clubs: [], players: [] };
}

/** Zeilen einer Tabelle (erste Zeile = Kopfzeile) in Vereine und Spieler umwandeln. */
export function parseRosterRows(rows) {
  const result = { clubs: [], players: [], warnings: [] };
  const headerIdx = rows.findIndex((r) => Array.isArray(r) && r.some((c) => clean(c)));
  if (headerIdx < 0) { result.warnings.push('Die Tabelle ist leer.'); return result; }
  const header = rows[headerIdx].map(norm);
  const col = Object.fromEntries(Object.entries(COLS).map(([k, names]) => [k, header.findIndex((h) => names.includes(h))]));
  if (col.club < 0) result.warnings.push('Spalte „Verein“ fehlt.');
  if (col.name < 0 && col.first < 0 && col.last < 0) result.warnings.push('Spalte „Spieler“ (oder „Vorname“/„Nachname“) fehlt.');
  if (result.warnings.length) return result;

  const clubs = new Map();
  rows.slice(headerIdx + 1).forEach((r, i) => {
    if (!Array.isArray(r)) return;
    const club = clean(r[col.club]);
    const team = col.team >= 0 ? clean(r[col.team]) : '';
    const name = col.name >= 0 && clean(r[col.name])
      ? clean(r[col.name])
      : [col.first >= 0 ? clean(r[col.first]) : '', col.last >= 0 ? clean(r[col.last]) : ''].filter(Boolean).join(' ');
    if (!club && !name) return; // leere Zeile
    if (!club) { result.warnings.push(`Zeile ${headerIdx + i + 2}: Verein fehlt, übersprungen.`); return; }
    if (!clubs.has(norm(club))) clubs.set(norm(club), { name: club, teams: [] });
    const c = clubs.get(norm(club));
    if (team && !c.teams.includes(team)) c.teams.push(team);
    if (name) result.players.push({ name, club: c.name, team });
  });
  result.clubs = [...clubs.values()];
  return result;
}

/** Einfache CSV (Trenner ; oder , – Excel speichert in Deutschland mit ;). */
export function parseCsv(text) {
  const src = text.replace(/^﻿/, '');
  const firstLine = src.split(/\r?\n/, 1)[0] ?? '';
  const sep = (firstLine.match(/;/g) || []).length >= (firstLine.match(/,/g) || []).length ? ';' : ',';
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

/** Neue Liste in die vorhandene übernehmen; doppelte Spieler (gleicher Name im gleichen Verein) werden aktualisiert. */
export function mergeRoster(old, incoming) {
  const clubs = new Map(old.clubs.map((c) => [norm(c.name), { name: c.name, teams: [...c.teams] }]));
  for (const c of incoming.clubs) {
    const cur = clubs.get(norm(c.name));
    if (!cur) clubs.set(norm(c.name), { name: c.name, teams: [...c.teams] });
    else for (const t of c.teams) if (!cur.teams.includes(t)) cur.teams.push(t);
  }
  const players = new Map(old.players.map((p) => [`${norm(p.club)}|${norm(p.name)}`, { ...p }]));
  let added = 0;
  for (const p of incoming.players) {
    const key = `${norm(p.club)}|${norm(p.name)}`;
    if (!players.has(key)) added++;
    players.set(key, { ...p, club: clubs.get(norm(p.club)).name });
  }
  const sorted = [...players.values()].sort((a, b) => a.club.localeCompare(b.club, 'de') || a.name.localeCompare(b.name, 'de'));
  return { roster: { clubs: [...clubs.values()].sort((a, b) => a.name.localeCompare(b.name, 'de')), players: sorted }, added };
}

/** Spieler eines Vereins (Groß-/Kleinschreibung egal). */
// Vereinsnamen tolerant vergleichen: "1.DC Neuwerk 1986 e.V." = "1. DC Neuwerk 1986 eV".
const clubKey = (v) => norm(v).replace(/[^a-z0-9äöüß]/g, '');

export function playersOfClub(roster, club) {
  return roster.players.filter((p) => clubKey(p.club) === clubKey(club));
}
