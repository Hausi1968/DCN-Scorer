// Einstellungen: werden lokal auf dem Gerät gespeichert.
import { STAT_KEYS } from '../core/stats.js';
import { load, save } from './storage.js';

export const DEFAULT_SETTINGS = Object.freeze({
  game: { startScore: 501, doubleOut: true, doubleIn: false, legsBestOf: 5, setsBestOf: 1 },
  boardStats: ['average', 'first9', 'count180', 'highFinish', 'checkoutRate'],
  checkoutSuggestions: true,
  showLastVisits: false,
  doubleQuery: true,
  doubleQueryFrom: 50,
  shortLegDarts: 18,
  highFinishFrom: 100,
  remote: { enabled: false, port: 4801 },
  homepage: { enabled: false, url: '', key: '' },
  spectator: {
    enabled: false,
    showCheckout: true,
    showLegHistory: true,
    stats: ['average', 'count180', 'highFinish'],
  },
});

export function loadSettings() {
  try {
    const raw = load('settings');
    if (!raw) return structuredClone(DEFAULT_SETTINGS);
    const s = structuredClone(DEFAULT_SETTINGS);
    Object.assign(s.game, raw.game ?? {});
    Object.assign(s.spectator, raw.spectator ?? {});
    Object.assign(s.remote, raw.remote ?? {});
    Object.assign(s.homepage, raw.homepage ?? {});
    for (const k of ['checkoutSuggestions', 'showLastVisits', 'doubleQuery', 'doubleQueryFrom', 'shortLegDarts', 'highFinishFrom']) {
      if (raw[k] !== undefined) s[k] = raw[k];
    }
    if (Array.isArray(raw.boardStats)) s.boardStats = raw.boardStats.filter((k) => STAT_KEYS.includes(k));
    if (Array.isArray(raw.spectator?.stats)) s.spectator.stats = raw.spectator.stats.filter((k) => STAT_KEYS.includes(k));
    return s;
  } catch {
    return structuredClone(DEFAULT_SETTINGS);
  }
}

export function saveSettings(settings) {
  save('settings', settings);
}
