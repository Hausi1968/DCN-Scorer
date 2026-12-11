// Spielplan: Spieltage mit Datum, eigener Mannschaft, Heim- und Gastverein. Fest geplant, aber änderbar.
import { InputError } from './x01.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}$/;

/** Spieltag prüfen und bereinigen. */
export function cleanFixture(f) {
  const out = {
    id: String(f.id || `st-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`),
    date: String(f.date ?? '').trim(),
    time: String(f.time ?? '').trim(),
    team: String(f.team ?? '').trim(),
    home: String(f.home ?? '').trim(),
    away: String(f.away ?? '').trim(),
    note: String(f.note ?? '').trim().slice(0, 200),
  };
  if (!DATE.test(out.date)) throw new InputError('Bitte ein Datum eintragen.');
  if (out.time && !TIME.test(out.time)) throw new InputError('Uhrzeit bitte als hh:mm.');
  if (!out.home || !out.away) throw new InputError('Bitte Heim- und Gastverein eintragen.');
  if (out.home.toLowerCase() === out.away.toLowerCase()) throw new InputError('Heim- und Gastverein sind gleich.');
  return out;
}

const byDate = (a, b) => (a.date + a.time).localeCompare(b.date + b.time);

/** Spieltag anlegen oder (gleiche id) ändern. */
export function saveFixture(list, f) {
  const clean = cleanFixture(f);
  const rest = list.filter((x) => x.id !== clean.id);
  return [...rest, clean].sort(byDate);
}

export function deleteFixture(list, id) {
  return list.filter((x) => x.id !== id);
}

/** Nächste Spieltage ab heute (YYYY-MM-DD), danach die vergangenen. */
export function upcoming(list, today) {
  const sorted = [...list].sort(byDate);
  return { next: sorted.filter((f) => f.date >= today), past: sorted.filter((f) => f.date < today).reverse() };
}

/** Datum für Anzeige: 2026-12-18 -> Fr 18.12.2026 */
export function formatDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const wd = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'][new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${wd} ${String(d).padStart(2, '0')}.${String(m).padStart(2, '0')}.${y}`;
}
