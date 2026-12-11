// Speichern über den Hauptprozess (Datei, stromausfallsicher).
// Ohne Electron (z. B. beim Testen im Browser) wird localStorage benutzt.
const bridge = typeof window !== 'undefined' ? window.dcn?.storage : undefined;

export function load(key) {
  if (bridge) return bridge.load(key);
  try { return JSON.parse(localStorage.getItem(`dcn-scorer.${key}`) ?? 'null'); } catch { return null; }
}

export function save(key, value) {
  if (bridge) {
    const ok = bridge.save(key, value);
    if (ok !== true) throw new Error(`Speichern fehlgeschlagen: ${ok}`);
    return;
  }
  if (value === null || value === undefined) localStorage.removeItem(`dcn-scorer.${key}`);
  else localStorage.setItem(`dcn-scorer.${key}`, JSON.stringify(value));
}

export function archive(id, record) {
  if (bridge) {
    const ok = bridge.archive(id, record);
    if (ok !== true) throw new Error(`Archivieren fehlgeschlagen: ${ok}`);
    return;
  }
  localStorage.setItem(`dcn-scorer.archiv.${id}`, JSON.stringify(record));
}
