// Oberfläche des Scorers: Start, Spiel einrichten, Zählen, Begegnung, Einstellungen.
import { gameHighlights, teamMatchHighlights, describeHighlight } from '../core/highlights.js';
import { createGame, addVisit, undo, editVisit, previewVisit, computeState, swapStarter, renamePlayers, InputError } from '../core/x01.js';
import { isFinishable } from '../core/darts.js';
import { STAT_KEYS, STAT_LABELS, computeStats } from '../core/stats.js';
import { TEMPLATES, createTeamMatch, startTeamGame, updateTeamGame, teamMatchResult, matchBlocks, setLineup, setStarter, blockDuplicates, blockEntries } from '../core/team-match.js';
import { loadSettings, saveSettings } from './settings.js';
import { buildBoard, legSummary, describeFormat, formatStat } from './board-model.js';
import * as storage from './storage.js';
import { buildUploadPayload, payloadFingerprint, teamFromRoster } from '../core/upload.js';
import { saveFixture, deleteFixture, upcoming, formatDate } from '../core/fixtures.js';
import { parseRosterRows, parseCsv, mergeRoster, emptyRoster, playersOfClub } from '../core/roster.js';

const view = document.getElementById('view');
const modal = document.getElementById('modal');
const toastEl = document.getElementById('toast');

let settings = loadSettings();
// Laufende Sitzung: entweder ein Einzelspiel oder eine Begegnung mit aktivem Spiel.
let session = loadSession();
if (session && !session.id) session.id = newId(session.kind === 'match' ? 'liga' : 'spiel');
let entry = '';

// ---------- Hilfen ----------

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'checked' || k === 'value' || k === 'disabled' || k === 'selected') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

let lastNotice = null; // letzter Hinweis, geht auch ans Handy
function toast(msg) {
  lastNotice = { id: Date.now(), text: msg };
  setTimeout(pushRemote, 0);
  toastEl.textContent = msg;
  toastEl.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (toastEl.hidden = true), 2600);
}

function loadSession() {
  try { return storage.load('session'); } catch { return null; }
}

/** Neue Spiel-ID aus Datum und Uhrzeit, z. B. 2026-12-11T15-02-00-123Z-liga */
function newId(kind) {
  return `${new Date().toISOString().replace(/[:.]/g, '-')}-${kind}`;
}

/**
 * Speichert den laufenden Stand sofort auf die Festplatte (nach jeder Aufnahme)
 * und legt jedes Spiel bzw. jede Begegnung zusätzlich im Archiv ab.
 */
function saveSession({ closing = false } = {}) {
  try {
    if (session) {
      session.updatedAt = new Date().toISOString();
      storage.archive(session.id, { ...session, closed: closing });
      queueUpload(session);
    }
    storage.save('session', closing ? null : session);
  } catch (e) {
    toast(`Achtung: ${e.message}`);
  }
}

// ---------- Übermittlung an die Homepage ----------

const uploadedFp = new Map(); // Spiel-ID -> zuletzt vorgemerkter Stand
/** Nach jedem beendeten Spiel den Stand an die Homepage schicken (über die Warteschlange). */
function queueUpload(s) {
  if (!settings.homepage.enabled || !window.dcn?.upload) return;
  try {
    const payload = buildUploadPayload(s, { shortLegDarts: settings.shortLegDarts, highFinishFrom: settings.highFinishFrom, scorer: `DCN-Scorer ${window.dcn.version ?? ''}`.trim(), teamOf: (club, names) => teamFromRoster(loadRoster(), club, names) });
    const fp = payloadFingerprint(payload);
    if (!fp || uploadedFp.get(s.id) === fp) return;
    uploadedFp.set(s.id, fp);
    window.dcn.upload.enqueue(payload);
  } catch (e) {
    toast(`Homepage: ${e.message}`);
  }
}

function uploadStatusText(st) {
  if (!st) return 'Nur im installierten Programm verfügbar.';
  if (!st.enabled) return 'Aus.';
  if (!st.configured) return 'Adresse und Schlüssel fehlen.';
  const when = (iso) => new Date(iso).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });
  const parts = [st.pending ? `${st.pending} Ergebnis(se) warten auf Übertragung.` : 'Alles übertragen.'];
  if (st.lastOk) parts.push(`Zuletzt erfolgreich: ${when(st.lastOk)}.`);
  if (st.lastError && st.pending) parts.push(`Letzter Fehler (${when(st.lastError.at)}): ${st.lastError.text}`);
  return parts.join(' ');
}

let lastUploadError = null;
window.dcn?.upload?.onStatus((st) => {
  const err = st.lastError?.text ?? null;
  if (st.pending && err && err !== lastUploadError) toast(`Homepage: ${err} – wird später erneut versucht.`);
  lastUploadError = st.pending ? err : null;
  const el = document.getElementById('upload-status');
  if (el) el.textContent = uploadStatusText(st);
});

function closeSession() {
  saveSession({ closing: true });
  session = null;
}

/** Fragt mit großen Tasten nach; liefert den gewählten Wert oder null bei Abbruch. */
let currentAsk = null; // offene Rückfrage, kann auch vom Handy beantwortet werden

function ask(title, options, { text, cancel = true } = {}) {
  return new Promise((resolve) => {
    const close = (val) => {
      if (currentAsk?.close !== close) return; // schon beantwortet (z. B. am Handy)
      currentAsk = null;
      modal.hidden = true; modal.replaceChildren(); window.removeEventListener('keydown', onKey, true); resolve(val);
      pushRemote();
    };
    currentAsk = { title, text, cancel, options: options.map((o) => ({ label: String(o.label), value: o.value, primary: Boolean(o.primary) })), close };
    const onKey = (e) => {
      const opt = options.find((o) => String(o.key ?? o.value) === e.key);
      if (opt) { e.preventDefault(); e.stopPropagation(); close(opt.value); }
      else if (e.key === 'Escape' && cancel) { e.preventDefault(); e.stopPropagation(); close(null); }
    };
    window.addEventListener('keydown', onKey, true);
    modal.replaceChildren(h('div', { class: 'dialog' },
      h('h3', {}, title),
      text ? h('p', {}, text) : null,
      h('div', { class: 'choices' },
        options.map((o) => h('button', { class: `btn ${o.primary ? 'primary' : ''}`, onclick: () => close(o.value) }, o.label)),
        cancel ? h('button', { class: 'btn', onclick: () => close(null) }, 'Abbrechen') : null),
    ));
    modal.hidden = false;
    pushRemote();
  });
}

/** Zahl eingeben (für Korrekturen). */
function askNumber(title, initial) {
  return new Promise((resolve) => {
    const input = h('input', { type: 'number', min: 0, max: 180, value: String(initial ?? ''), class: 'entry' });
    const close = (val) => { modal.hidden = true; modal.replaceChildren(); resolve(val); };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') close(Number(input.value));
      if (e.key === 'Escape') close(null);
    });
    modal.replaceChildren(h('div', { class: 'dialog' },
      h('h3', {}, title), input,
      h('div', { class: 'choices' },
        h('button', { class: 'btn primary', onclick: () => close(Number(input.value)) }, 'Übernehmen'),
        h('button', { class: 'btn', onclick: () => close(null) }, 'Abbrechen'))));
    modal.hidden = false;
    input.focus();
    input.select();
  });
}

/** Spielernamen einer Seite eingeben/ändern (freiwillig). Liefert Namen oder null. */
function askNames(title, current, candidates) {
  return new Promise((resolve) => {
    const inputs = current.map((n, k) => h('input', { type: 'text', value: /^(Heim|Gast|Spieler|Partner) \d$/.test(n) ? '' : n, placeholder: n }));
    const close = (val) => { modal.hidden = true; modal.replaceChildren(); resolve(val); };
    const ok = () => close(inputs.map((x) => x.value));
    for (const x of inputs) x.addEventListener('keydown', (e) => { if (e.key === 'Enter') ok(); if (e.key === 'Escape') close(null); });
    modal.replaceChildren(h('div', { class: 'dialog names-dialog' },
      h('h3', {}, title),
      h('p', { class: 'muted' }, 'Freiwillig – leer lassen ist in Ordnung.'),
      h('div', { class: 'form names' }, inputs.map((x) => withPicker(x, ...candidates))),
      h('div', { class: 'choices' },
        h('button', { class: 'btn primary', onclick: ok }, 'Übernehmen'),
        h('button', { class: 'btn', onclick: () => close(null) }, 'Abbrechen'))));
    modal.hidden = false;
    inputs[0].focus();
  });
}

/** Namen am Spielbildschirm eintragen/ändern – jederzeit, auch während des Spiels. */
async function editSideNames(side) {
  const game = currentGame();
  const roster = loadRoster();
  const club = session.kind === 'match' ? (side === 0 ? session.match.home.club : session.match.away.club) : null;
  const candidates = club ? pickList(roster, club) : [roster.players, { groupByClub: true }];
  const names = await askNames(`Spieler: ${game.sides[side].name}`, game.sides[side].players, candidates);
  if (!names) return;
  if (session.kind === 'match') {
    const i = session.activeGame;
    const slot = session.match.games[i];
    const other = side === 0 ? slot.awayPlayers : slot.homePlayers;
    const entry = { label: slot.label, homePlayers: side === 0 ? names : other, awayPlayers: side === 1 ? names : other };
    const msgs = blockDuplicates([...blockEntries(session.match, i).filter((e) => e.homePlayers), entry]);
    if (msgs.length) return toast(msgs.join(' '));
  }
  const next = renamePlayers(game, side, names);
  setCurrentGame(next);
  if (session.kind === 'match') {
    const i = session.activeGame;
    session.match.games[i] = { ...session.match.games[i], homePlayers: next.sides[0].players, awayPlayers: next.sides[1].players };
    saveSession();
  }
  showGame();
}

// ---------- Navigation ----------

document.querySelectorAll('[data-nav]').forEach((b) =>
  b.addEventListener('click', () => (b.dataset.nav === 'home' ? showHome() : showSettings())));

// Logo und Überschrift-Grafik: fehlt die Datei, Text bzw. nichts anzeigen.
const broken = (img) => img.complete && img.naturalWidth === 0;
const onMissing = (img, fn) => { if (broken(img)) fn(); else img.addEventListener('error', fn); };
document.querySelectorAll('img[data-hide-on-error]').forEach((img) => onMissing(img, () => (img.hidden = true)));
document.querySelectorAll('img[data-fallback-text]').forEach((img) => onMissing(img, () => {
  img.hidden = true;
  document.querySelector('.title-text').hidden = false;
}));

function showHome() {
  entry = '';
  const resume = session ? h('button', { class: 'btn big red', onclick: resumeSession }, 'Weiterspielen') : null;
  view.replaceChildren(h('div', { class: 'home' },
    resume,
    h('button', { class: 'btn big primary', onclick: showNewGame }, 'Neues Spiel'),
    h('button', { class: 'btn big primary', onclick: showNewMatch }, 'Neues Ligaspiel'),
    h('button', { class: 'btn big primary', onclick: () => showFixtures() }, 'Spielplan'),
    h('button', { class: 'btn big', onclick: showRoster }, 'Spieler & Vereine'),
    h('button', { class: 'btn big', onclick: showSettings }, 'Einstellungen')),
    ...(settings.remote.enabled && window.dcn?.remote ? [remoteHomeLine()] : []),
    ...(window.dcn?.version ? [h('div', { class: 'app-version' }, `DCN-Scorer Version ${window.dcn.version}`)] : []));
  pushSpectator();
}

function resumeSession() {
  if (!session) return showHome();
  if (session.kind === 'match') {
    if (session.activeGame !== null && session.activeGame !== undefined) return showGame();
    return showMatch();
  }
  return showGame();
}

// ---------- Einzelspiel einrichten ----------

function gameConfigFields(cfg) {
  const startSel = h('select', { name: 'startScore' }, [101, 301, 501, 701, 1001].map((v) => h('option', { value: String(v), selected: v === cfg.startScore }, v)));
  const legs = h('input', { type: 'number', name: 'legsBestOf', min: 1, max: 21, step: 2, value: String(cfg.legsBestOf) });
  const sets = h('input', { type: 'number', name: 'setsBestOf', min: 1, max: 13, step: 2, value: String(cfg.setsBestOf) });
  const dOut = h('input', { type: 'checkbox', name: 'doubleOut', checked: cfg.doubleOut });
  const dIn = h('input', { type: 'checkbox', name: 'doubleIn', checked: cfg.doubleIn });
  const fields = [
    h('label', {}, 'Startpunkte'), startSel,
    h('label', {}, 'Legs pro Set (Best of)'), legs,
    h('label', {}, 'Sets pro Spiel (Best of)'), sets,
    h('label', {}, 'Ausmachen'), h('div', { class: 'checks' }, h('label', {}, dOut, 'Double-Out'), h('label', {}, dIn, 'Double-In')),
  ];
  const read = () => ({
    startScore: Number(startSel.value),
    legsBestOf: Math.max(1, Number(legs.value) | 0),
    setsBestOf: Math.max(1, Number(sets.value) | 0),
    doubleOut: dOut.checked,
    doubleIn: dIn.checked,
  });
  return { fields, read };
}

function showNewGame() {
  const cfg = gameConfigFields(settings.game);
  const allPlayers = loadRoster().players;
  const doubles = h('input', { type: 'checkbox' });
  const a1 = h('input', { type: 'text', placeholder: 'Spieler 1 (Name freiwillig)' });
  const a2 = h('input', { type: 'text', placeholder: 'Partner', hidden: true });
  const b1 = h('input', { type: 'text', placeholder: 'Spieler 2 (Name freiwillig)' });
  const b2 = h('input', { type: 'text', placeholder: 'Partner', hidden: true });
  doubles.addEventListener('change', () => { a2.hidden = b2.hidden = !doubles.checked; });
  const starterSel = h('select', { class: 'starter' }, h('option', { value: '0' }, 'Seite 1'), h('option', { value: '1' }, 'Seite 2'));
  const start = async () => {
    const pa = [a1.value.trim() || 'Spieler 1', ...(doubles.checked ? [a2.value.trim() || 'Partner 1'] : [])];
    const pb = [b1.value.trim() || 'Spieler 2', ...(doubles.checked ? [b2.value.trim() || 'Partner 2'] : [])];
    const config = cfg.read();
    // Gewähltes Format bleibt Standard für das nächste Spiel, bis es geändert wird.
    settings.game = { ...config };
    saveSettings(settings);
    const bull = Number(starterSel.value);
    if (session && !(await confirmReplaceSession())) return;
    if (session) closeSession();
    session = { id: newId('spiel'), kind: 'single', game: createGame({ sides: [{ players: pa }, { players: pb }], config, bullWinner: bull }) };
    saveSession();
    showGame();
  };
  view.replaceChildren(h('div', { class: 'card' },
    h('h2', {}, 'Neues Spiel'),
    h('div', { class: 'form' },
      h('label', {}, 'Doppel'), h('div', { class: 'checks' }, h('label', {}, doubles, 'zwei Spieler je Seite')),
      h('label', {}, 'Seite 1'), h('div', { class: 'row' }, [a1, a2].map((i) => withPicker(i, allPlayers, { groupByClub: true }))),
      h('label', {}, 'Seite 2'), h('div', { class: 'row' }, [b1, b2].map((i) => withPicker(i, allPlayers, { groupByClub: true }))),
      h('label', {}, 'Anwurf im 1. Leg'), starterSel,
      ...cfg.fields),
    h('div', { class: 'form-actions' },
      h('button', { class: 'btn primary big', onclick: start }, 'Spiel starten'),
      h('button', { class: 'btn big', onclick: showHome }, 'Zurück'))));
  a1.focus();
}

// ---------- Zählen ----------

function currentGame() {
  if (!session) return null;
  if (session.kind === 'single') return session.game;
  return session.match.games[session.activeGame]?.game ?? null;
}

function setCurrentGame(game) {
  if (session.kind === 'single') session.game = game;
  else session.match = updateTeamGame(session.match, session.activeGame, game);
  saveSession();
}

function showGame() {
  const game = currentGame();
  if (!game) return showHome();
  const board = buildBoard(game, {
    statKeys: settings.boardStats,
    checkout: settings.checkoutSuggestions,
    lastVisits: settings.showLastVisits ? 4 : 0,
    shortLegDarts: settings.shortLegDarts,
  });

  const panels = board.sides.map((s, idx) => h('section', { class: `player ${s.active ? 'active' : ''}` },
    h('div', { class: 'name' }, h('span', {}, s.name), s.starter ? h('span', { title: 'Anwurf in diesem Leg' }, h('span', { class: 'dot' })) : null),
    h('div', { class: 'thrower' },
      h('span', {}, s.active && s.players.length > 1 ? `Am Board: ${board.playerToThrow}` : s.name === s.players.join(' / ') ? '' : s.players.join(' / ')),
      h('button', { class: 'btn edit-names', title: 'Spielernamen eintragen oder ändern (freiwillig)', onclick: () => editSideNames(idx) }, '✎ Namen')),
    h('div', { class: 'remaining' }, s.remaining ?? (s.winner ? 'Sieg' : '')),
    h('div', { class: 'score-line' },
      h('span', { class: 'darts' }, 'Geworfene Darts ', h('b', {}, String(s.darts)))),
    h('div', { class: 'checkout' }, s.checkout ? s.checkout.join('  ') : ''),
    settings.showLastVisits ? h('div', { class: 'last-visits', title: 'Letzte 4 Aufnahmen in diesem Leg' },
      h('span', { class: 'lv-label' }, 'Letzte Würfe'),
      s.lastVisits.length
        ? s.lastVisits.map((v, k) => h('span', { class: `lv${v.bust ? ' bust' : ''}${k === s.lastVisits.length - 1 ? ' newest' : ''}` }, v.bust ? `${v.score} ✕` : String(v.score)))
        : h('span', { class: 'lv empty' }, '–')) : null,
    // Statistik als kleine Kacheln: Wert groß, Bezeichnung darunter.
    // Beim Average stehen Leg und Spiel untereinander.
    s.stats.length ? h('div', { class: 'stat-tiles' }, s.stats.map((st) => st.legValue !== undefined
      ? h('div', { class: 'tile avg2', title: '3-Dart-Average: oben dieses Leg, unten das ganze Spiel' },
        h('div', { class: 'avg-row' }, h('span', {}, 'Leg'), h('b', {}, st.legValue)),
        h('div', { class: 'avg-row' }, h('span', {}, 'Spiel'), h('b', {}, st.value)),
        h('span', {}, SHORT_LABELS[st.key] ?? st.label))
      : h('div', { class: 'tile', title: st.label },
        h('b', {}, st.value), h('span', {}, SHORT_LABELS[st.key] ?? st.label)))) : null));

  const starter = board.sides.findIndex((x) => x.starter);
  const swapBtn = board.finished ? null : h('button', {
    class: 'btn swap',
    title: 'Anwurf in diesem Leg tauschen',
    onclick: () => doSwapStarter(),
  }, starter === 0 ? '◀  Anwurf' : 'Anwurf  ▶');
  // Spielstand mittig zwischen beiden Seiten, wie auf einer Anzeigetafel.
  const [s0, s1] = board.sides;
  const tally = h('div', { class: 'tally', title: game.config.setsBestOf > 1 ? 'Sets und Legs im laufenden Set' : 'Gewonnene Legs' },
    game.config.setsBestOf > 1 ? h('span', { class: 'tally-sets' }, `Sets ${s0.sets} : ${s1.sets}`) : null,
    h('span', { class: 'tally-label' }, 'Legs'),
    h('b', {}, `${s0.legs} : ${s1.legs}`));
  const head = h('div', { class: 'format' },
    h('span', {}, board.format),
    h('div', { class: 'head-center' }, swapBtn, tally),
    h('span', {}, board.finished ? 'Spiel beendet' : `Leg ${board.legNumber}`),
    session.kind === 'match' ? h('button', { class: 'btn', onclick: () => { session.activeGame = null; saveSession(); showMatch(); } }, 'Zur Begegnung') : null);

  let side;
  if (board.finished) {
    side = h('aside', { class: 'side-panel' },
      h('div', { class: 'result-banner' }, `${board.sides[board.winner].name} gewinnt`),
      h('button', { class: 'btn red', onclick: () => doUndo() }, 'Letzte Aufnahme zurücknehmen'),
      session.kind === 'match'
        ? h('button', { class: 'btn primary big', onclick: () => { session.activeGame = null; saveSession(); showMatch(); } }, 'Weiter zur Begegnung')
        : h('button', { class: 'btn primary big', onclick: () => { closeSession(); showHome(); } }, 'Spiel abschließen'));
  } else {
    const entryEl = h('div', { class: 'entry', id: 'entry' }, entry || '0');
    const key = (label, onclick, cls = '') => h('button', { class: cls, onclick }, label);
    side = h('aside', { class: 'side-panel' },
      entryEl,
      h('div', { class: 'keypad' },
        ...[7, 8, 9, 4, 5, 6, 1, 2, 3].map((n) => key(String(n), () => typeDigit(String(n)))),
        key('←', () => backspace()),
        key('0', () => typeDigit('0')),
        key('OK', () => submit(), 'ok')),
      h('div', { class: 'quick' }, [26, 41, 45, 60, 81, 85, 100, 140].map((v) => h('button', { onclick: () => { entry = String(v); submit(); } }, v))),
      h('div', { class: 'side-actions' },
        h('button', { class: 'btn red', onclick: () => doUndo(), disabled: game.visits.length === 0 }, 'Rückgängig'),
        h('button', { class: 'btn end', title: 'Spiel beenden', onclick: () => doEnd() }, 'ENDE')));
  }

  const history = board.finished
    ? h('div', { class: 'history final' }, finalSummary(board, game))
    : h('div', { class: 'history' }, historyTable(board, game));
  view.replaceChildren(h('div', { class: 'game' }, head, panels[0], panels[1], side, h('div', { class: 'history-wrap' }, history)));
  if (!board.finished) requestAnimationFrame(() => { history.scrollTop = history.scrollHeight; }); // neueste Aufnahme sichtbar halten
  pushSpectator(board);
}

const hlOpts = () => ({ highFinishFrom: settings.highFinishFrom, shortLegDarts: settings.shortLegDarts });

/** Endstand eines Spiels: Ergebnis, Statistik beider Seiten und Bestleistungen. */
function finalSummary(board, game) {
  const st = computeStats(computeState(game), { shortLegDarts: settings.shortLegDarts }).sides;
  const [a, b] = board.sides;
  const score = game.config.setsBestOf > 1 ? `Sets ${a.sets} : ${b.sets}` : `Legs ${a.legsTotal} : ${b.legsTotal}`;
  // Nur die Werte, die in den Einstellungen für das Board ausgewählt sind.
  const rows = settings.boardStats.map((k) => [STAT_LABELS[k], (x) => formatStat(k, x[k])]);
  const hl = gameHighlights(game, hlOpts());
  return [
    h('div', { class: 'final-head' }, h('span', {}, 'Endstand'), h('b', {}, score), h('span', { class: 'win' }, `${board.sides[board.winner].name} gewinnt`)),
    h('table', { class: 'final-table' },
      h('tr', {}, h('th', {}, ''), h('th', {}, a.name), h('th', {}, b.name)),
      rows.map(([label, f]) => h('tr', {}, h('td', {}, label), h('td', {}, f(st[0])), h('td', {}, f(st[1]))))),

    highlightBlock('Bestleistungen', [hl.filter((x) => x.side === 0), hl.filter((x) => x.side === 1)], [a.name, b.name], false),
  ];
}

/** Bestleistungen in zwei Spalten (je Seite/Mannschaft), gruppiert nach Art, je Spiel und Spieler zusammengefasst. */
function highlightBlock(title, bySide, names, withGame) {
  const groups = [
    ['180', '180er', (xs) => `${xs.length}×`],
    ['highFinish', 'High Finishes', (xs) => xs.map((x) => x.value).join(', ')],
    ['shortLeg', 'Short Legs', (xs) => `${xs.map((x) => x.value).join(', ')} Darts`],
  ];
  const column = (list) => {
    const parts = groups.map(([type, label, fmt]) => {
      const of = list.filter((x) => x.type === type);
      if (!of.length) return null;
      const byKey = new Map();
      for (const x of of) {
        const k = `${x.game ?? ''}|${x.player}`;
        if (!byKey.has(k)) byKey.set(k, []);
        byKey.get(k).push(x);
      }
      return h('div', { class: 'hl-group' },
        h('div', { class: 'hl-type' }, `${label} (${of.length})`),
        h('ul', {}, [...byKey.values()].map((xs) => h('li', {},
          withGame ? h('span', { class: 'hl-game' }, xs[0].game) : null,
          h('span', {}, xs[0].player), h('b', {}, fmt(xs))))));
    }).filter(Boolean);
    return parts.length ? parts : h('p', { class: 'muted' }, 'keine');
  };
  return h('div', { class: 'highlights' },
    h('h3', {}, title),
    h('div', { class: 'hl-cols' }, bySide.map((list, i) => h('div', {}, h('h4', {}, names[i]), column(list)))));
}

const SHORT_LABELS = { average: 'Ø 3 Darts', first9: 'Ø First 9', count180: '180', count140: '140+', count100: '100+', highFinish: 'Hi-Finish', shortLegs: 'Short Legs', checkoutRate: 'Doppel %' };

function historyTable(board, game) {
  // Aufnahmen des aktuellen Legs, Zeile = Runde, links Seite 1, rechts Seite 2.
  const rows = [];
  const dartsSoFar = [0, 0];
  for (const v of board.legVisits) {
    dartsSoFar[v.side] += v.darts;
    v.dartsSoFar = dartsSoFar[v.side];
    let row = rows.at(-1);
    if (!row || row[v.side]) { row = [null, null]; rows.push(row); }
    row[v.side] = v;
  }
  // Je Seite zwei Spalten (Wurf, Rest), in der Mitte die Darts der Runde.
  const cells = (v) => {
    if (!v) return [h('td', {}, ''), h('td', {}, '')];
    const attrs = { class: 'clickable', title: 'Antippen zum Korrigieren', onclick: () => correctVisit(game, v.index) };
    return [
      h('td', { ...attrs, class: 'clickable h-score' }, h('span', { class: v.bust ? 'bust' : '' }, v.score)),
      h('td', { ...attrs, class: 'clickable h-rest' }, String(v.remaining), h('span', { class: 'hist-edit' }, ' ✎')),
    ];
  };
  const start = String(game.config.startScore);
  return h('table', { class: 'hist5' },
    h('tr', {}, h('td', { colspan: 5, class: 'hist-hint' }, board.showingPreviousLeg
      ? `Ergebnis Leg ${board.shownLegNumber} · bleibt stehen bis zur ersten Eingabe im nächsten Leg`
      : 'Spielverlauf dieses Legs · Aufnahme antippen zum Korrigieren ✎')),
    h('tr', { class: 'hist-names' }, h('td', { colspan: 2 }, h('b', {}, board.sides[0].name)), h('td', { class: 'h-darts' }, 'Darts'), h('td', { colspan: 2 }, h('b', {}, board.sides[1].name))),
    // Von oben nach unten: Startwert oben, neueste Aufnahme unten.
    h('tr', { class: 'hist-start' }, h('td', {}, ''), h('td', { class: 'h-rest' }, start), h('td', { class: 'h-darts' }, '0'), h('td', {}, ''), h('td', { class: 'h-rest' }, start)),
    rows.map((r) => h('tr', {}, ...cells(r[0]),
      h('td', { class: 'h-darts' }, String(Math.max(r[0]?.dartsSoFar ?? 0, r[1]?.dartsSoFar ?? 0))),
      ...cells(r[1]))));
}

function renderEntry() {
  const el = document.getElementById('entry');
  if (el) el.textContent = entry || '0';
}

function typeDigit(d) {
  if (entry.length >= 3) return;
  entry = entry === '0' ? d : entry + d;
  renderEntry();
}

function backspace() {
  entry = entry.slice(0, -1);
  renderEntry();
}

async function submit() {
  const game = currentGame();
  if (!game) return;
  const score = Number(entry || '0');
  entry = '';
  renderEntry();
  const p = previewVisit(game, score);
  if (p.error) return toast(p.error);
  const visit = { score };
  if (p.checkout) {
    const opts = [];
    for (let d = p.minDarts; d <= 3; d++) opts.push({ label: `${d}. Dart`, value: d, key: String(d), primary: true });
    const darts = opts.length === 1 ? opts[0].value : await ask('Mit dem wievielten Dart ausgemacht?', opts);
    if (darts === null) return;
    visit.darts = darts;
    if (settings.doubleQuery && game.config.doubleOut) {
      const dd = [];
      for (let d = 1; d <= darts; d++) dd.push({ label: String(d), value: d, key: String(d), primary: true });
      const atDouble = dd.length === 1 ? 1 : await ask('Wie viele Darts gingen aufs Doppel?', dd);
      if (atDouble === null) return;
      visit.dartsAtDouble = atDouble;
    }
  } else if (settings.doubleQuery && game.config.doubleOut
    && p.remainingBefore <= settings.doubleQueryFrom && isFinishable(p.remainingBefore, true)) {
    const atDouble = await ask('Wie viele Darts gingen aufs Doppel?',
      [0, 1, 2, 3].map((d) => ({ label: String(d), value: d, key: String(d), primary: d > 0 })));
    if (atDouble === null) return;
    visit.dartsAtDouble = atDouble;
  }
  try {
    setCurrentGame(addVisit(game, visit));
  } catch (e) {
    if (e instanceof InputError) return toast(e.message);
    throw e;
  }
  if (p.bust) toast('Überworfen – zählt 0');
  showGame();
  if (p.checkout) showLegPopup(legSummary(currentGame()));
}

let legPopupTimer = null;
/** Nach jedem gewonnenen Leg 5 Sekunden das Ergebnis zeigen (antippen schließt sofort). */
function showLegPopup(sum) {
  if (!sum) return;
  document.querySelector('.leg-popup')?.remove();
  clearTimeout(legPopupTimer);
  const [a, b] = sum.names;
  const close = () => { clearTimeout(legPopupTimer); el.remove(); window.removeEventListener('keydown', close, true); };
  const el = h('div', { class: 'leg-popup', onclick: () => close() },
    h('div', { class: 'leg-card' },
      h('div', { class: 'leg-title' }, sum.matchFinished ? 'Spiel gewonnen' : `Leg ${sum.legNumber} gewonnen`),
      h('div', { class: 'leg-winner' }, sum.winnerName),
      sum.player && sum.player !== sum.winnerName ? h('div', { class: 'leg-player' }, sum.player) : null,
      h('div', { class: 'leg-finish' }, `Checkout ${sum.checkout}`),
      h('table', { class: 'leg-table' },
        h('tr', {}, h('th', {}, ''), h('th', {}, a), h('th', {}, b)),
        sum.sets ? h('tr', {}, h('td', {}, 'Sets'), h('td', {}, String(sum.sets[0])), h('td', {}, String(sum.sets[1]))) : null,
        h('tr', { class: 'leg-score' }, h('td', {}, 'Legs'), h('td', {}, String(sum.legs[0])), h('td', {}, String(sum.legs[1]))),
        h('tr', {}, h('td', {}, 'Darts im Leg'), h('td', {}, String(sum.darts[0])), h('td', {}, String(sum.darts[1])))),
      h('div', { class: 'leg-bar' }, h('span', {}))));
  document.body.append(el);
  // Ein Tastendruck schließt das Popup und zählt trotzdem als Eingabe fürs neue Leg.
  setTimeout(() => window.addEventListener('keydown', close, true), 0);
  legPopupTimer = setTimeout(close, 5000);
}

async function doSwapStarter() {
  const game = currentGame();
  const state = computeState(game);
  if (state.currentLeg.visits.length > 0) {
    const ok = await ask('Anwurf in diesem Leg tauschen?', [{ label: 'Tauschen', value: true, primary: true }],
      { text: 'Die schon eingegebenen Aufnahmen dieses Legs werden dem jeweils anderen Spieler zugeordnet.' });
    if (!ok) return;
  }
  try {
    setCurrentGame(swapStarter(game));
  } catch (e) {
    if (e instanceof InputError) return toast(e.message);
    throw e;
  }
  showGame();
}

/** ENDE: laufendes Spiel bzw. Begegnung vorzeitig beenden. Der Stand bleibt im Archiv gespeichert. */
async function doEnd() {
  if (session.kind === 'match') {
    const choice = await ask('Was möchtest du beenden?', [
      { label: 'Nur dieses Spiel unterbrechen', value: 'pause', key: '1' },
      { label: 'Ganze Begegnung beenden', value: 'end', key: '2', primary: true },
    ], { text: 'Der Stand bleibt gespeichert.' });
    if (choice === 'pause') { session.activeGame = null; saveSession(); return showMatch(); }
    if (choice !== 'end') return;
  } else {
    const ok = await ask('Spiel jetzt beenden?', [{ label: 'Beenden', value: true, key: '1', primary: true }],
      { text: 'Der Stand bleibt im Archiv gespeichert.' });
    if (!ok) return;
  }
  session.endedEarly = new Date().toISOString();
  closeSession();
  showHome();
}

function doUndo() {
  const game = currentGame();
  if (!game || game.visits.length === 0) return;
  setCurrentGame(undo(game));
  toast('Letzte Aufnahme zurückgenommen');
  showGame();
}

async function correctVisit(game, index) {
  const old = game.visits[index];
  const score = await askNumber(`Aufnahme korrigieren (bisher ${old.score})`, old.score);
  if (score === null || Number.isNaN(score)) return;
  // Darts beim Checkout übernehmen, sonst neu abfragen.
  let next = { score, darts: old.darts, dartsAtDouble: old.dartsAtDouble };
  const state = computeState({ ...game, visits: game.visits.slice(0, index) });
  const before = state.remaining ? state.remaining[state.toThrow] : null;
  if (before !== null && before - score === 0 && !old.darts) {
    const darts = await ask('Mit dem wievielten Dart ausgemacht?',
      [1, 2, 3].map((d) => ({ label: `${d}. Dart`, value: d, key: String(d), primary: true })));
    if (darts === null) return;
    next = { ...next, darts };
  }
  try {
    setCurrentGame(editVisit(game, index, next));
    toast('Aufnahme korrigiert');
  } catch (e) {
    if (e instanceof InputError) return toast(e.message);
    throw e;
  }
  showGame();
}

// Tastatur: Ziffern, Rücktaste, Enter, Strg+Z.
window.addEventListener('keydown', (e) => {
  if (!modal.hidden) return;
  if (!document.getElementById('entry')) return;
  if (e.target instanceof HTMLInputElement) return;
  if (/^[0-9]$/.test(e.key)) { typeDigit(e.key); e.preventDefault(); }
  else if (e.key === 'Backspace') { backspace(); e.preventDefault(); }
  else if (e.key === 'Enter') { submit(); e.preventDefault(); }
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { doUndo(); e.preventDefault(); }
  else if (e.key === 'Escape') { entry = ''; renderEntry(); }
});

// ---------- Begegnung ----------

// ---- Spieler & Vereine (Excel-Import) ----
const loadRoster = () => storage.load('roster') ?? emptyRoster();
const saveRoster = (r) => storage.save('roster', r);

/** <datalist> mit Vorschlägen; liefert [id, Element]. */
function datalist(id, values) {
  return h('datalist', { id }, [...new Set(values)].map((v) => h('option', { value: v })));
}

/**
 * Eingabefeld plus Auswahlliste (Dropdown) mit Spielern. Auswahl füllt das Feld,
 * freies Eintippen bleibt möglich. players: [{ name, club, team }]
 */
function withPicker(input, players, { groupByClub = false } = {}) {
  if (!players.length) return input;
  const opt = (p) => h('option', { value: p.name }, p.team ? `${p.name} (${p.team})` : p.name);
  let options;
  if (groupByClub) {
    const clubs = [...new Set(players.map((p) => p.club))];
    options = clubs.map((c) => h('optgroup', { label: c }, players.filter((p) => p.club === c).map(opt)));
  } else options = players.map(opt);
  const sel = h('select', { class: 'picker', title: 'Spieler aus der Liste wählen' }, h('option', { value: '' }, '▾ Liste'), options);
  sel.addEventListener('change', () => { if (sel.value) input.value = sel.value; sel.value = ''; input.focus(); });
  const wrap = h('div', { class: 'pick' }, input, sel);
  // Doppel: Partner-Feld wird ein-/ausgeblendet – Auswahl mitnehmen.
  new MutationObserver(() => { wrap.hidden = input.hidden; }).observe(input, { attributes: true, attributeFilter: ['hidden'] });
  wrap.hidden = input.hidden;
  return wrap;
}

/** Spieler des Vereins; gibt es dafür keine, alle Spieler nach Verein gruppiert. */
function pickList(roster, club) {
  const own = playersOfClub(roster, club);
  return own.length ? [own] : [roster.players, { groupByClub: true }];
}

async function readRosterFile(file) {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.csv') || lower.endsWith('.txt')) return [parseCsv(await file.text())];
  if (lower.endsWith('.xlsx')) {
    if (!window.dcn?.readXlsx) throw new Error('Excel-Dateien kann nur das installierte Programm lesen. Bitte als CSV speichern.');
    const sheets = await window.dcn.readXlsx(new Uint8Array(await file.arrayBuffer()));
    return sheets.map((x) => x.rows);
  }
  throw new Error('Bitte eine Excel-Datei (.xlsx) oder CSV-Datei wählen. Alte .xls-Dateien bitte in Excel als .xlsx speichern.');
}

function showRoster() {
  const roster = loadRoster();
  const file = h('input', { type: 'file', accept: '.xlsx,.csv', hidden: true });
  file.addEventListener('change', async () => {
    const f = file.files[0];
    if (!f) return;
    try {
      let merged = loadRoster(), added = 0;
      const warnings = [];
      for (const rows of await readRosterFile(f)) {
        const parsed = parseRosterRows(rows);
        if (!parsed.players.length && !parsed.clubs.length) { warnings.push(...parsed.warnings); continue; }
        warnings.push(...parsed.warnings);
        const m = mergeRoster(merged, parsed);
        merged = m.roster; added += m.added;
      }
      if (!added && !merged.players.length) return toast(warnings[0] ?? 'Keine Spieler gefunden.');
      saveRoster(merged);
      showRoster();
      toast(`${added} Spieler neu eingelesen${warnings.length ? ` · ${warnings.length} Hinweis(e)` : ''}`);
    } catch (e) {
      toast(e.message);
    }
  });
  const clear = async () => {
    const ok = await ask('Ganze Spielerliste löschen?', [{ label: 'Löschen', value: true, primary: true }], { text: 'Laufende und gespeicherte Spiele bleiben erhalten.' });
    if (!ok) return;
    saveRoster(emptyRoster());
    showRoster();
  };
  view.replaceChildren(h('div', { class: 'card' },
    h('h2', {}, 'Spieler & Vereine'),
    h('p', {}, 'Excel-Datei (.xlsx) oder CSV mit den Spalten ', h('b', {}, 'Verein'), ', ', h('b', {}, 'Mannschaft'), ' (freiwillig) und ',
      h('b', {}, 'Spieler'), ' – oder statt „Spieler“ die Spalten ', h('b', {}, 'Vorname'), ' und ', h('b', {}, 'Nachname'),
      '. Erste Zeile = Überschriften. Mehrfaches Einlesen ergänzt die Liste, doppelte Spieler werden nicht doppelt angelegt.'),
    h('div', { class: 'form-actions' },
      file,
      h('button', { class: 'btn primary big', onclick: () => file.click() }, 'Excel-Datei einlesen'),
      roster.players.length ? h('button', { class: 'btn big', onclick: clear }, 'Liste löschen') : null,
      h('button', { class: 'btn big', onclick: showHome }, 'Zurück')),
    h('p', {}, `${roster.clubs.length} Vereine · ${roster.players.length} Spieler`),
    roster.clubs.map((c) => h('div', { class: 'roster-club' },
      h('h3', {}, c.name, c.teams.length ? h('span', { class: 'muted' }, ` · Mannschaften: ${c.teams.join(', ')}`) : null),
      h('div', { class: 'roster-players' }, playersOfClub(roster, c.name).map((p) =>
        h('span', { class: 'chip' }, p.name, p.team ? h('small', {}, ` ${p.team}`) : null)))))));
}

/** Neue Begegnung anlegen (optional aus einem Spieltag des Spielplans). */
function createMatchSession(home, away, fixture = null) {
  if (session) closeSession(); // Vorheriges wird archiviert
  session = {
    id: newId('liga'),
    kind: 'match',
    fixture: fixture ? { id: fixture.id, date: fixture.date, time: fixture.time, team: fixture.team } : null,
    match: createTeamMatch({ template: TEMPLATES.dkv, home: { club: home }, away: { club: away } }),
    activeGame: null,
  };
  saveSession();
}

/** Läuft schon etwas? Dann nachfragen, bevor es ersetzt wird. */
async function confirmReplaceSession() {
  if (!session) return true;
  return ask('Laufendes Spiel bzw. Begegnung beenden?', [{ label: 'Beenden und neu anlegen', value: true, primary: true }],
    { text: 'Der bisherige Stand bleibt im Archiv gespeichert.' });
}

// ---------- Spielplan ----------
const loadFixtures = () => storage.load('fixtures') ?? [];
const saveFixtures = (l) => storage.save('fixtures', l);
const todayIso = () => new Date().toLocaleDateString('sv-SE'); // YYYY-MM-DD in Ortszeit

function fixtureLine(f) {
  return `${formatDate(f.date)}${f.time ? ` ${f.time}` : ''}${f.team ? ` · ${f.team}` : ''} · ${f.home} – ${f.away}`;
}

function showFixtures(editId = null) {
  const list = loadFixtures();
  const roster = loadRoster();
  const editing = list.find((f) => f.id === editId) ?? null;
  const ours = '1.DC Neuwerk 1986 e.V.';
  const fDate = h('input', { type: 'date', value: editing?.date ?? '' });
  const fTime = h('input', { type: 'time', value: editing?.time ?? '19:30' });
  const fTeam = h('input', { type: 'text', placeholder: 'z. B. C2 oder E1', value: editing?.team ?? '' });
  const fHome = h('input', { type: 'text', value: editing?.home ?? ours, list: 'dl-clubs' });
  const fAway = h('input', { type: 'text', placeholder: 'Gastverein', value: editing?.away ?? '', list: 'dl-clubs' });
  const swap = () => { [fHome.value, fAway.value] = [fAway.value, fHome.value]; };
  const save = () => {
    try {
      saveFixtures(saveFixture(list, { id: editing?.id, date: fDate.value, time: fTime.value, team: fTeam.value, home: fHome.value, away: fAway.value }));
    } catch (e) { return toast(e.message); }
    toast(editing ? 'Spieltag geändert' : 'Spieltag eingetragen');
    showFixtures();
  };
  const del = async (f) => {
    const ok = await ask('Spieltag löschen?', [{ label: 'Löschen', value: true, primary: true }], { text: fixtureLine(f) });
    if (ok) { saveFixtures(deleteFixture(loadFixtures(), f.id)); showFixtures(); }
  };
  const startFrom = async (f) => {
    if (!(await confirmReplaceSession())) return;
    createMatchSession(f.home, f.away, f);
    showMatch();
  };
  const { next, past } = upcoming(list, todayIso());
  const row = (f) => h('tr', { class: editing?.id === f.id ? 'editing' : '' },
    h('td', {}, formatDate(f.date), f.time ? ` ${f.time}` : ''),
    h('td', {}, f.team),
    h('td', {}, f.home), h('td', {}, f.away),
    h('td', { class: 'actions' },
      h('button', { class: 'btn primary', onclick: () => startFrom(f) }, 'Begegnung starten'),
      h('button', { class: 'btn', onclick: () => showFixtures(f.id) }, 'Ändern'),
      h('button', { class: 'btn', onclick: () => del(f) }, 'Löschen')));
  const table = (rows) => h('table', { class: 'games-table' },
    h('tr', {}, h('th', {}, 'Datum'), h('th', {}, 'Mannschaft'), h('th', {}, 'Heim'), h('th', {}, 'Gast'), h('th', {}, '')), rows.map(row));
  view.replaceChildren(h('div', { class: 'card fixtures' },
    h('h2', {}, 'Spielplan'),
    datalist('dl-clubs', [ours, ...roster.clubs.map((c) => c.name)]),
    h('h3', {}, editing ? 'Spieltag ändern' : 'Spieltag eintragen'),
    h('div', { class: 'form' },
      h('label', {}, 'Datum / Uhrzeit'), h('div', { class: 'row' }, fDate, fTime),
      h('label', {}, 'Unsere Mannschaft'), fTeam,
      h('label', {}, 'Heimverein'), fHome,
      h('label', {}, 'Gastverein'), h('div', { class: 'row' }, fAway, h('button', { class: 'btn', onclick: swap, title: 'Heim und Gast tauschen' }, '⇄ tauschen'))),
    h('div', { class: 'form-actions' },
      h('button', { class: 'btn primary big', onclick: save }, editing ? 'Änderung speichern' : 'Spieltag speichern'),
      editing ? h('button', { class: 'btn big', onclick: () => showFixtures() }, 'Abbrechen') : null,
      h('button', { class: 'btn big', onclick: showHome }, 'Zurück')),
    h('h3', {}, 'Nächste Spieltage'),
    next.length ? table(next) : h('p', { class: 'muted' }, 'keine'),
    past.length ? [h('h3', {}, 'Vergangene Spieltage'), table(past)] : null));
}

function showNewMatch() {
  const tpl = TEMPLATES.dkv;
  const roster = loadRoster();
  const clubList = datalist('dl-clubs', roster.clubs.map((c) => c.name));
  const home = h('input', { type: 'text', value: '1.DC Neuwerk 1986 e.V.', list: 'dl-clubs' });
  const away = h('input', { type: 'text', placeholder: 'Gastverein', required: true, list: 'dl-clubs' });
  const start = async () => {
    if (!home.value.trim() || !away.value.trim()) {
      toast('Bitte Heim- und Gastverein eintragen');
      (home.value.trim() ? away : home).focus();
      return;
    }
    if (!(await confirmReplaceSession())) return;
    createMatchSession(home.value.trim(), away.value.trim());
    showMatch();
  };
  view.replaceChildren(h('div', { class: 'card' },
    h('h2', {}, 'Neues Ligaspiel (Begegnung)'), clubList,
    h('div', { class: 'form' },
      h('label', {}, 'Vorlage'), h('div', {}, `${tpl.name}: 4 Einzel, 2 Doppel, 4 Einzel · ${describeFormat(tpl.gameConfig)}`),
      h('label', {}, 'Heimverein *'), home,
      h('label', {}, 'Gastverein *'), away),
    h('p', {}, '* Pflichtfeld. Spielernamen sind freiwillig.'),
    h('div', { class: 'form-actions' },
      h('button', { class: 'btn primary big', onclick: start }, 'Begegnung anlegen'),
      h('button', { class: 'btn big', onclick: showHome }, 'Zurück'))));
  away.focus();
}

function showMatch() {
  const m = session.match;
  const r = teamMatchResult(m);
  const resultText = r.finished ? (r.result === 'draw' ? 'Unentschieden' : `${r.result === 'home' ? m.home.club : m.away.club} gewinnt`) : 'läuft';
  view.replaceChildren(h('div', { class: 'card' },
    h('div', { class: 'match-head' },
      h('span', {}, m.home.club),
      h('span', { class: 'match-score' }, `${r.points[0]} : ${r.points[1]}`),
      h('span', {}, m.away.club)),
    session.fixture ? h('p', { class: 'muted' }, `Spieltag ${formatDate(session.fixture.date)}${session.fixture.time ? ` ${session.fixture.time}` : ''}${session.fixture.team ? ` · ${session.fixture.team}` : ''}`) : null,
    r.finished ? h('div', { class: 'result-banner' }, `Endstand · ${resultText}`) : null,
    h('p', {}, `Legs gesamt ${r.legs[0]} : ${r.legs[1]} · ${resultText}`),
    h('table', { class: 'games-table' },
      h('tr', {}, h('th', {}, 'Spiel'), h('th', {}, m.home.club), h('th', {}, m.away.club), h('th', {}, 'Anwurf'), h('th', {}, 'Legs'), h('th', {}, 'Status')),
      matchBlocks(m).map((block, bi) => [
        h('tr', { class: 'block-row' },
          h('td', { colspan: 6 },
            h('b', {}, block.label),
            block.games.some((i) => !m.games[i].game)
              ? h('button', { class: 'btn', onclick: () => showLineup(bi) }, 'Aufstellung eintragen')
              : null)),
        block.games.map((i) => {
          const slot = m.games[i];
          const g = r.games[i];
          const planned = !slot.game;
          const names = (p) => (p ? p.join(' / ') : '–');
          const starter = slot.game ? slot.game.bullWinner : slot.starter;
          return h('tr', { class: `clickable${planned ? ' planned' : ''}`, onclick: () => openTeamGame(i) },
            h('td', {}, slot.label),
            h('td', { class: g.winner === 0 ? 'win' : '' }, names(slot.homePlayers)),
            h('td', { class: g.winner === 1 ? 'win' : '' }, names(slot.awayPlayers)),
            h('td', {}, starter === 1 ? 'Gast' : 'Heim'),

            h('td', {}, g.legs ? `${g.legs[0]} : ${g.legs[1]}` : ''),
            h('td', {}, planned && slot.homePlayers ? 'aufgestellt' : g.status));
        }),
      ])),
    highlightBlock(r.finished ? 'Bestleistungen der Begegnung' : 'Bestleistungen bisher', teamMatchHighlights(m, hlOpts()), [m.home.club, m.away.club], true),
    h('div', { class: 'form-actions' },
      r.finished ? h('button', { class: 'btn primary big', onclick: () => { closeSession(); showHome(); } }, 'Begegnung abschließen') : null,
      h('button', { class: 'btn big', onclick: showHome }, 'Start'))));
  pushSpectator();
}


/** Doppelte Namen melden und die betroffenen Felder rot markieren. true = abbrechen. */
async function rejectDuplicates(msgs, inputs) {
  for (const x of inputs) x.classList.remove('dup');
  if (!msgs.length) return false;
  const names = new Set(msgs.map((t) => t.match(/„(.+?)“/)?.[1].toLowerCase()));
  for (const x of inputs) if (names.has(x.value.trim().toLowerCase().replace(/\s+/g, ' '))) x.classList.add('dup');
  await ask('Spieler doppelt aufgestellt', [{ label: 'OK', value: true, primary: true }], { text: msgs.join(' '), cancel: false });
  return true;
}

/** Aufstellung für einen ganzen Block (z. B. Einzel 1–4) eintragen, so wie die Paarungen angesagt werden. */
function showLineup(bi) {
  const m = session.match;
  const block = matchBlocks(m)[bi];
  const roster = loadRoster();
  const rows = block.games.filter((i) => !m.games[i].game).map((i) => {
    const slot = m.games[i];
    const n = slot.type === 'double' ? 2 : 1;
    const mk = (side, k, value) => h('input', { type: 'text', placeholder: `${side} ${k + 1}`, value: value ?? '' });
    const home = Array.from({ length: n }, (_, k) => mk('Heim', k, slot.homePlayers?.[k]));
    const away = Array.from({ length: n }, (_, k) => mk('Gast', k, slot.awayPlayers?.[k]));
    return { i, slot, home, away };
  });
  const save = async () => {
    // Im Block darf jeder Spieler pro Mannschaft nur einmal vorkommen (auch gegen schon laufende Spiele).
    const done = block.games.filter((i) => m.games[i].game).map((i) => ({ label: m.games[i].label, homePlayers: m.games[i].homePlayers, awayPlayers: m.games[i].awayPlayers }));
    const msgs = blockDuplicates([...done, ...rows.map((r) => ({ label: r.slot.label, homePlayers: r.home.map((x) => x.value), awayPlayers: r.away.map((x) => x.value) }))]);
    if (await rejectDuplicates(msgs, rows.flatMap((r) => [...r.home, ...r.away]))) return;
    let next = session.match;
    for (const r of rows) {
      next = setLineup(next, r.i, {
        homePlayers: r.home.map((x, k) => x.value.trim() || `Heim ${k + 1}`),
        awayPlayers: r.away.map((x, k) => x.value.trim() || `Gast ${k + 1}`),
        starter: r.slot.starter ?? 0,
      });
    }
    session.match = next;
    saveSession();
    toast('Aufstellung gespeichert');
    showMatch();
  };
  view.replaceChildren(h('div', { class: 'card' },
    h('h2', {}, `Aufstellung ${block.label}`),
    block.type === 'double' ? h('p', {}, 'Wurfreihenfolge im Doppel: Heim Spieler 1, Gast Spieler 1, Heim Spieler 2, Gast Spieler 2.') : null,
    h('table', { class: 'lineup-table' },
      h('tr', {}, h('th', {}, 'Spiel'), h('th', {}, m.home.club), h('th', {}, m.away.club)),
      rows.map((r) => h('tr', {},
        h('td', {}, h('b', {}, r.slot.label)),
        h('td', {}, h('div', { class: 'stack' }, r.home.map((x) => withPicker(x, ...pickList(roster, m.home.club))))),
        h('td', {}, h('div', { class: 'stack' }, r.away.map((x) => withPicker(x, ...pickList(roster, m.away.club)))))))),
    h('p', { class: 'muted' }, 'Namen sind freiwillig und lassen sich auch im Spiel über „✎ Namen“ ändern. Den Anwurf tauschst du im Spiel mit dem roten Pfeil-Knopf.'),
    h('div', { class: 'form-actions' },
      h('button', { class: 'btn primary big', onclick: save }, 'Aufstellung speichern'),
      h('button', { class: 'btn big', onclick: showMatch }, 'Zurück'))));
  rows[0]?.home[0].focus();
}

/** Spiel der Begegnung öffnen bzw. sofort starten – Namen aus der Aufstellung (freiwillig), Anwurf aus der Übersicht. */
async function openTeamGame(i) {
  const slot = session.match.games[i];
  if (slot.game) { session.activeGame = i; saveSession(); return showGame(); }
  const n = slot.type === 'double' ? 2 : 1;
  const names = (list, side) => Array.from({ length: n }, (_, k) => String(list?.[k] ?? '').trim() || `${side} ${k + 1}`);
  try {
    session.match = startTeamGame(session.match, i, {
      homePlayers: names(slot.homePlayers, 'Heim'),
      awayPlayers: names(slot.awayPlayers, 'Gast'),
      bullWinner: slot.starter ?? 0,
    });
  } catch (e) {
    if (e instanceof InputError) return toast(e.message);
    throw e;
  }
  session.activeGame = i;
  saveSession();
  showGame();
}

// ---------- Einstellungen ----------

function showSettings() {
  const s = structuredClone(settings);
  const cfg = gameConfigFields(s.game);
  const statChecks = (list) => h('div', { class: 'checks' }, STAT_KEYS.map((k) => {
    const cb = h('input', { type: 'checkbox', checked: list.includes(k) });
    cb.addEventListener('change', () => {
      const i = list.indexOf(k);
      if (cb.checked && i < 0) list.push(k);
      if (!cb.checked && i >= 0) list.splice(i, 1);
    });
    return h('label', {}, cb, STAT_LABELS[k]);
  }));
  const toggle = (obj, key, label) => {
    const cb = h('input', { type: 'checkbox', checked: obj[key] });
    cb.addEventListener('change', () => (obj[key] = cb.checked));
    return h('label', {}, cb, label);
  };
  const dqFrom = h('input', { type: 'number', min: 2, max: 170, value: String(s.doubleQueryFrom) });
  const shortLeg = h('input', { type: 'number', min: 9, max: 60, value: String(s.shortLegDarts) });
  const hiFin = h('input', { type: 'number', min: 2, max: 170, value: String(s.highFinishFrom) });
  const rPort = h('input', { type: 'number', min: 1024, max: 65535, value: String(s.remote.port) });
  const hpUrl = h('input', { type: 'url', placeholder: 'https://www.dc-neuwerk.de/dcn-scorer/api/ergebnis.php', value: s.homepage.url });
  const hpKey = h('input', { type: 'password', placeholder: 'Schlüssel aus config.php', value: s.homepage.key, autocomplete: 'off' });
  const hpStatus = h('div', { class: 'remote-info', id: 'upload-status' });
  const readHp = () => ({ ...s.homepage, url: hpUrl.value.trim(), key: hpKey.value.trim() });
  if (window.dcn?.upload) window.dcn.upload.status().then((st) => (hpStatus.textContent = uploadStatusText(st)));
  else hpStatus.textContent = uploadStatusText(null);
  const hpTest = async () => {
    if (!window.dcn?.upload) return;
    hpStatus.textContent = 'Prüfe Verbindung …';
    const r = await window.dcn.upload.test(readHp());
    hpStatus.textContent = r.ok ? `✔ ${r.text}` : `✘ ${r.text}`;
  };
  const rInfo = h('div', { class: 'remote-info' });
  const showRemoteInfo = (res) => rInfo.replaceChildren(...remoteInfoLines(res));
  if (window.dcn?.remote) window.dcn.remote.info().then(showRemoteInfo);
  else rInfo.textContent = 'Nur im installierten Programm verfügbar.';
  const save = async () => {
    s.remote.port = Number(rPort.value) || 4801;
    const remoteChanged = s.remote.enabled !== settings.remote.enabled || s.remote.port !== settings.remote.port;
    s.game = cfg.read();
    s.doubleQueryFrom = Number(dqFrom.value) || 50;
    s.shortLegDarts = Number(shortLeg.value) || 18;
    s.highFinishFrom = Number(hiFin.value) || 100;
    s.homepage = readHp();
    const homepageOn = s.homepage.enabled && !settings.homepage.enabled;
    const spectatorChanged = s.spectator.enabled !== settings.spectator.enabled;
    settings = s;
    saveSettings(settings);
    if (spectatorChanged) window.dcn?.toggleSpectator(settings.spectator.enabled);
    if (remoteChanged && window.dcn?.remote) {
      const res = await window.dcn.remote.enable(settings.remote.enabled, settings.remote.port);
      if (res.error) { toast(`Fernbedienung: ${res.error}`); return showSettings(); }
    }
    if (homepageOn && session) queueUpload(session);
    window.dcn?.upload?.flush();
    toast('Einstellungen gespeichert');
    if (session) resumeSession(); else showHome();
  };
  view.replaceChildren(h('div', { class: 'card' },
    h('h2', {}, 'Einstellungen'),
    h('div', { class: 'form' },
      h('label', {}, 'Standard-Format'), h('span', {}, 'gilt für neue Einzelspiele'),
      ...cfg.fields,
      h('label', {}, 'Statistik am Board'), statChecks(s.boardStats),
      h('label', {}, 'Hilfen'), h('div', { class: 'checks' },
        toggle(s, 'checkoutSuggestions', 'Checkout-Vorschläge'),
        toggle(s, 'showLastVisits', 'Letzte 4 Würfe anzeigen'),
        toggle(s, 'doubleQuery', 'Darts aufs Doppel abfragen (Doppelquote)')),
      h('label', {}, 'Doppel-Abfrage ab Rest'), dqFrom,
      h('label', {}, 'Short Leg bis Darts'), shortLeg,
      h('label', {}, 'High Finish ab'), hiFin,
      h('label', {}, 'Zuschauerfenster'), h('div', { class: 'checks' },
        toggle(s.spectator, 'enabled', 'anzeigen (2. Bildschirm oder Beamer)'),
        toggle(s.spectator, 'showCheckout', 'Checkout-Weg'),
        toggle(s.spectator, 'showLegHistory', 'Aufnahmen im Leg')),
      h('label', {}, 'Statistik im Zuschauerfenster'), statChecks(s.spectator.stats),
      h('label', {}, 'Fernbedienung'), h('div', { class: 'checks' },
        toggle(s.remote, 'enabled', 'Eingabe auch per Handy oder anderem Rechner im gleichen WLAN')),
      h('label', {}, 'Port'), rPort,
      h('label', {}, 'Homepage'), h('div', { class: 'checks' },
        toggle(s.homepage, 'enabled', 'Ergebnisse nach jedem Spiel an die Homepage übertragen')),
      h('label', {}, 'Empfänger-Adresse'), hpUrl,
      h('label', {}, 'Schlüssel'), hpKey,
      h('label', {}, 'Übertragung'), h('div', {}, hpStatus,
        window.dcn?.upload ? h('div', { class: 'checks' },
          h('button', { class: 'btn', onclick: hpTest }, 'Verbindung testen'),
          h('button', { class: 'btn', onclick: async () => (hpStatus.textContent = uploadStatusText(await window.dcn.upload.flush())) }, 'Jetzt senden')) : null),
      h('label', {}, 'Adresse und PIN'), h('div', {}, rInfo,
        window.dcn?.remote ? h('button', { class: 'btn', onclick: async () => showRemoteInfo(await window.dcn.remote.newPin(settings.remote.port)) }, 'Neue PIN erzeugen') : null)),
    h('div', { class: 'form-actions' },
      h('button', { class: 'btn primary big', onclick: save }, 'Speichern'),
      h('button', { class: 'btn big', onclick: () => (session ? resumeSession() : showHome()) }, 'Abbrechen'))));
}

// ---------- Zuschauerfenster ----------

function pushSpectator() {
  pushRemote();
  if (!window.dcn || !settings.spectator.enabled) return;
  const game = currentGame();
  let payload = { kind: 'idle' };
  if (game) {
    const sp = settings.spectator;
    const b = buildBoard(game, { statKeys: sp.stats, checkout: sp.showCheckout, shortLegDarts: settings.shortLegDarts });
    payload = {
      kind: 'game',
      format: b.format,
      legNumber: b.legNumber,
      finished: b.finished,
      winner: b.winner,
      playerToThrow: b.playerToThrow,
      showSets: game.config.setsBestOf > 1,
      sides: b.sides.map(({ name, players, remaining, sets, legs, darts, active, starter, checkout, stats }) =>
        ({ name, players, remaining, sets, legs, darts, active, starter, checkout, stats })),
      legVisits: sp.showLegHistory ? b.legVisits : [],
    };
    if (session.kind === 'match') {
      const r = teamMatchResult(session.match);
      payload.match = { home: session.match.home.club, away: session.match.away.club, points: r.points, label: session.match.games[session.activeGame].label };
    }
  } else if (session?.kind === 'match') {
    const r = teamMatchResult(session.match);
    payload = { kind: 'match', home: session.match.home.club, away: session.match.away.club, points: r.points, legs: r.legs };
  }
  window.dcn.updateSpectator(payload);
}

window.dcn?.onSpectatorClosed(() => {
  settings.spectator.enabled = false;
  saveSettings(settings);
});

if (settings.spectator.enabled) window.dcn?.toggleSpectator(true);
showHome();


// ---------- Fernbedienung (Handy/PC im WLAN) ----------

/** Adresse(n) und PIN als Zeilen für die Anzeige. */
function remoteInfoLines(res) {
  if (res?.error) return [h('div', { class: 'bad' }, res.error)];
  const info = res?.info;
  if (!info) return [h('div', { class: 'muted' }, 'ausgeschaltet – Haken setzen und speichern')];
  return [
    ...(info.urls.length ? info.urls : ['(keine Netzwerkverbindung gefunden)']).map((u, k) => h('div', {}, 'Im Browser öffnen: ', h('b', {}, u),
      info.reachable?.[k] === false ? h('span', { class: 'bad' }, ' – von außen gesperrt') : info.reachable?.[k] ? h('span', { class: 'win' }, ' ✓') : null)),
    info.reachable?.some((x) => x === false) ? h('div', { class: 'bad' },
      'Der Rechner lässt keine Verbindungen aus dem Netz zu. Am Mac: Systemeinstellungen → Datenschutz & Sicherheit → Lokales Netzwerk → Electron bzw. Terminal erlauben, danach neu starten. Unter Windows: Firewall-Abfrage „Zugriff zulassen“ für private Netzwerke bestätigen.') : null,
    h('div', {}, 'PIN: ', h('b', { class: 'pin' }, info.pin), ` · verbundene Geräte: ${info.clients}`),
  ].filter(Boolean);
}

function remoteHomeLine() {
  const el = h('div', { class: 'remote-info home-remote' });
  window.dcn.remote.info().then((res) => el.replaceChildren(h('b', {}, 'Fernbedienung: '), ...remoteInfoLines(res)));
  return el;
}

function onGameView() { return Boolean(view.querySelector('.game')); }

function pushRemote() {
  if (!window.dcn?.remote || !settings.remote.enabled) return;
  const game = onGameView() ? currentGame() : null;
  let payload = { kind: 'idle' };
  if (game) {
    const b = buildBoard(game, { checkout: settings.checkoutSuggestions, shortLegDarts: settings.shortLegDarts });
    payload = {
      kind: 'game',
      legNumber: b.legNumber,
      finished: b.finished,
      playerToThrow: b.sides.some((x) => x.players.length > 1) ? b.playerToThrow : null,
      sides: b.sides.map(({ name, remaining, legs, darts, active, winner, checkout }) => ({ name, remaining, legs, darts, active, winner, checkout })),
    };
    if (session.kind === 'match') {
      const r = teamMatchResult(session.match);
      payload.match = { label: session.match.games[session.activeGame].label, points: r.points };
    }
  }
  payload.prep = remotePrep();
  if (lastNotice) payload.notice = lastNotice;
  if (currentAsk) {
    payload.question = { title: currentAsk.title, text: currentAsk.text ?? null, cancel: currentAsk.cancel, options: currentAsk.options };
  }
  window.dcn.remote.update(payload);
}

/** Daten für Spielplan und Aufstellung am Handy. */
function remotePrep() {
  const roster = loadRoster();
  const players = {};
  for (const p of roster.players) (players[p.club] ??= []).push(p.team ? `${p.name}|${p.team}` : p.name);
  const prep = {
    today: todayIso(),
    fixtures: loadFixtures(),
    clubs: roster.clubs.map((c) => c.name),
    teams: [...new Set(roster.clubs.flatMap((c) => c.teams))],
    players,
    busy: Boolean(session && session.kind !== 'match'),
    match: null,
  };
  if (session?.kind === 'match') {
    const m = session.match;
    const pick = (club) => playersOfClub(roster, club).map((p) => p.name);
    prep.match = {
      id: session.id,
      home: m.home.club,
      away: m.away.club,
      fixture: session.fixture,
      homePlayers: pick(m.home.club),
      awayPlayers: pick(m.away.club),
      blocks: matchBlocks(m).map((b) => ({
        label: b.label,
        type: b.type,
        games: b.games.map((i) => ({
          i, label: m.games[i].label, homePlayers: m.games[i].homePlayers, awayPlayers: m.games[i].awayPlayers,
          starter: m.games[i].game ? m.games[i].game.bullWinner : (m.games[i].starter ?? null), started: Boolean(m.games[i].game),
        })),
      })),
    };
  }
  return prep;
}

/** Nach einer Änderung vom Handy die passende Ansicht am Scorer neu zeichnen. */
function refreshAfterRemote() {
  if (view.querySelector('.match-head')) showMatch();
  else if (view.querySelector('.fixtures')) showFixtures();
  else if (view.querySelector('.home')) showHome();
  else pushRemote();
}

function onRemotePrepCommand(cmd) {
  try {
    if (cmd.type === 'fixture:save') {
      saveFixtures(saveFixture(loadFixtures(), cmd.fixture ?? {}));
      toast('Spielplan geändert (vom Handy)');
    } else if (cmd.type === 'fixture:delete') {
      saveFixtures(deleteFixture(loadFixtures(), String(cmd.id)));
      toast('Spieltag gelöscht (vom Handy)');
    } else if (cmd.type === 'match:create') {
      if (session) return toast('Am Scorer läuft noch ein Spiel oder eine Begegnung – dort erst beenden.');
      const f = loadFixtures().find((x) => x.id === cmd.fixtureId) ?? null;
      const home = String(f?.home ?? cmd.home ?? '').trim();
      const away = String(f?.away ?? cmd.away ?? '').trim();
      if (!home || !away) return toast('Bitte Heim- und Gastverein eintragen.');
      createMatchSession(home, away, f);
      toast(`Begegnung ${home} – ${away} angelegt (vom Handy)`);
      if (view.querySelector('.home')) return showMatch();
    } else if (cmd.type === 'lineup:save') {
      if (session?.kind !== 'match' || session.id !== cmd.matchId) return toast('Diese Begegnung ist am Scorer nicht mehr offen.');
      const m = session.match;
      const block = matchBlocks(m)[cmd.block];
      if (!block) return;
      const rows = (cmd.rows ?? []).filter((r) => block.games.includes(r.i) && !m.games[r.i].game);
      const names = (a, n) => Array.from({ length: n }, (_, k) => String(a?.[k] ?? '').trim().slice(0, 60));
      const done = block.games.filter((i) => m.games[i].game).map((i) => ({ label: m.games[i].label, homePlayers: m.games[i].homePlayers, awayPlayers: m.games[i].awayPlayers }));
      const entries = rows.map((r) => {
        const n = m.games[r.i].type === 'double' ? 2 : 1;
        return { r, n, label: m.games[r.i].label, homePlayers: names(r.homePlayers, n), awayPlayers: names(r.awayPlayers, n) };
      });
      const msgs = blockDuplicates([...done, ...entries]);
      if (msgs.length) return toast(msgs.join(' '));
      let next = m;
      for (const e of entries) {
        next = setLineup(next, e.r.i, {
          homePlayers: e.homePlayers.map((x, k) => x || `Heim ${k + 1}`),
          awayPlayers: e.awayPlayers.map((x, k) => x || `Gast ${k + 1}`),
          starter: m.games[e.r.i].starter ?? 0,
        });
      }
      session.match = next;
      saveSession();
      toast(`Aufstellung ${block.label} gespeichert (vom Handy)`);
    } else return;
  } catch (e) {
    if (e instanceof InputError) return toast(e.message);
    throw e;
  }
  refreshAfterRemote();
}

function onRemoteCommand(cmd) {
  if (cmd.type.includes(':')) return onRemotePrepCommand(cmd);
  if (cmd.type === 'answer') {
    if (!currentAsk) return;
    const opt = currentAsk.options.find((o) => o.value === cmd.value);
    if (opt) currentAsk.close(opt.value);
    else if (cmd.value === null && currentAsk.cancel) currentAsk.close(null);
    return;
  }
  if (currentAsk || !onGameView()) return; // erst die offene Frage beantworten
  const game = currentGame();
  if (!game || computeState(game).finished && cmd.type === 'visit') return;
  if (cmd.type === 'visit' && Number.isInteger(cmd.score) && cmd.score >= 0 && cmd.score <= 180) {
    entry = String(cmd.score);
    submit();
  } else if (cmd.type === 'undo') {
    doUndo();
  }
}

if (window.dcn?.remote) {
  window.dcn.remote.onCommand(onRemoteCommand);
  if (settings.remote.enabled) window.dcn.remote.enable(true, settings.remote.port);
}
