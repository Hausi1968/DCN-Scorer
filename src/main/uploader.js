// Übermittlung an die Homepage mit Warteschlange: Jedes beendete Spiel kommt erst in
// die Warteschlange (auf der Festplatte) und wird dann geschickt. Ohne Internet bleibt
// es dort liegen und wird automatisch nachgeschickt, sobald die Homepage erreichbar ist.

const QUEUE_KEY = 'upload-queue';
const RETRY_MS = 60_000;

/**
 * store: { load(key), save(key, value) } (siehe store.js)
 * getConfig: () => ({ enabled, url, key })
 * fetchFn: fetch-kompatibel (Electron: net.fetch)
 * onStatus: (status) => void – nach jeder Änderung
 */
export function createUploader({ store, getConfig, fetchFn = fetch, onStatus = () => {}, retryMs = RETRY_MS }) {
  let timer = null;
  let running = null;
  const read = () => {
    const q = store.load(QUEUE_KEY);
    return { ...(q ?? {}), items: q?.items ?? {}, lastOk: q?.lastOk ?? null, lastError: q?.lastError ?? null, sent: q?.sent ?? 0 };
  };
  const write = (q) => store.save(QUEUE_KEY, q);

  function status() {
    const q = read();
    const cfg = getConfig() ?? {};
    return { enabled: Boolean(cfg.enabled), configured: Boolean(cfg.url && cfg.key), pending: Object.keys(q.items).length, lastOk: q.lastOk, lastError: q.lastError, sent: q.sent };
  }

  async function sendOne(cfg, payload) {
    const res = await fetchFn(cfg.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-DCN-Key': cfg.key },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20_000),
    });
    let body = null;
    try { body = await res.json(); } catch { /* keine JSON-Antwort */ }
    if (!res.ok || !body?.ok) {
      const why = body?.error ?? `HTTP ${res.status}`;
      const err = new Error(why);
      err.permanent = res.status === 400 || res.status === 422; // Daten passen nicht – nicht endlos wiederholen
      throw err;
    }
    return body;
  }

  /** Alles in der Warteschlange schicken. Läuft nie doppelt. */
  function flush() {
    if (running) return running;
    running = (async () => {
      const cfg = getConfig() ?? {};
      if (!cfg.enabled || !cfg.url || !cfg.key) return status();
      for (const [id, payload] of Object.entries(read().items)) {
        try {
          await sendOne(cfg, payload);
          const q = read();
          // Nur entfernen, wenn in der Zwischenzeit kein neuerer Stand derselben Begegnung kam.
          if (q.items[id] && q.items[id].updatedAt === payload.updatedAt) delete q.items[id];
          q.lastOk = new Date().toISOString();
          q.lastError = null;
          q.sent += 1;
          write(q);
        } catch (e) {
          const q = read();
          q.lastError = { at: new Date().toISOString(), text: friendly(e) };
          if (e.permanent) {
            q.failed = { ...(q.failed ?? {}), [id]: payload };
            delete q.items[id];
          }
          write(q);
          if (!e.permanent) break; // Homepage nicht erreichbar: später alles erneut versuchen
        }
      }
      return status();
    })().finally(() => {
      running = null;
      onStatus(status());
      schedule();
    });
    return running;
  }

  function schedule() {
    clearTimeout(timer);
    timer = null;
    const s = status();
    if (s.enabled && s.configured && s.pending) {
      timer = setTimeout(flush, retryMs);
      timer.unref?.(); // hält das Programm nicht am Leben
    }
  }

  return {
    status,
    flush,
    /** Neuen Stand eines Spiels bzw. einer Begegnung vormerken (ersetzt einen älteren). */
    enqueue(payload) {
      if (!payload?.id) return status();
      const q = read();
      q.items[payload.id] = payload;
      write(q);
      flush();
      return status();
    },
    /** Verbindung prüfen, ohne Daten zu speichern. */
    async test(cfg) {
      try {
        const body = await sendOne(cfg, { version: 1, test: true });
        return { ok: true, text: body.message ?? 'Verbindung in Ordnung.' };
      } catch (e) {
        return { ok: false, text: friendly(e) };
      }
    },
    stop() { clearTimeout(timer); },
  };
}

function friendly(e) {
  const msg = String(e?.message ?? e);
  if (e?.name === 'TimeoutError') return 'Homepage antwortet nicht (Zeitüberschreitung).';
  if (/fetch failed|ENOTFOUND|ECONNREFUSED|ERR_INTERNET|ERR_NAME|ERR_CONNECTION/i.test(msg)) return 'Keine Verbindung zur Homepage (kein Internet?).';
  if (/HTTP 401|HTTP 403|Schlüssel/i.test(msg)) return `Zugang abgelehnt: ${msg}`;
  return msg;
}
