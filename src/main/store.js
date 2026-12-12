// Dateispeicher für Einstellungen, laufendes Spiel und abgeschlossene Spiele.
// Jede Datei wird erst vollständig in eine Hilfsdatei geschrieben, auf die Platte
// gezwungen (fsync) und dann umbenannt. So bleibt bei Stromausfall immer entweder
// der alte oder der neue Stand erhalten, nie eine halbe Datei.
import fs from 'node:fs';
import path from 'node:path';

const SAFE_KEY = /^[a-z0-9._-]+$/i;

export function writeFileAtomic(file, text) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${file}.tmp`;
  const fd = fs.openSync(tmp, 'w');
  try {
    fs.writeSync(fd, text);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.bak`);
  fs.renameSync(tmp, file);
  try {
    const dfd = fs.openSync(dir, 'r');
    fs.fsyncSync(dfd);
    fs.closeSync(dfd);
  } catch {
    // Unter Windows lassen sich Ordner nicht öffnen; dort reicht das Umbenennen.
  }
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return undefined;
  }
}

export function createStore(baseDir) {
  fs.mkdirSync(path.join(baseDir, 'archiv'), { recursive: true });
  const fileFor = (key) => {
    if (!SAFE_KEY.test(key)) throw new Error(`Ungültiger Schlüssel: ${key}`);
    return path.join(baseDir, `${key}.json`);
  };
  return {
    baseDir,
    /** Liest einen Stand; ist die Datei beschädigt, wird die Sicherung genommen. */
    load(key) {
      const file = fileFor(key);
      const value = readJson(file);
      if (value !== undefined) return value;
      const backup = readJson(`${file}.bak`);
      return backup === undefined ? null : backup;
    },
    save(key, value) {
      const file = fileFor(key);
      if (value === null || value === undefined) {
        fs.rmSync(file, { force: true });
        return;
      }
      writeFileAtomic(file, JSON.stringify(value));
    },
    /** Abgeschlossenes oder laufendes Spiel dauerhaft ablegen (eine Datei pro Spiel). */
    archive(id, record) {
      if (!SAFE_KEY.test(id)) throw new Error(`Ungültige Spiel-ID: ${id}`);
      writeFileAtomic(path.join(baseDir, 'archiv', `${id}.json`), JSON.stringify(record, null, 2));
    },
    listArchive() {
      return fs.readdirSync(path.join(baseDir, 'archiv')).filter((f) => f.endsWith('.json')).sort();
    },
  };
}
