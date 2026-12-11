// Fernbedienung im Browser (Handy/PC): zeigt den Spielstand und schickt Eingaben an den Scorer.
const app = document.getElementById('app');
const conn = document.getElementById('conn');
let pin = localStorage.getItem('dcn-remote-pin') || '';
let state = null;
let entry = '';
let es = null;
let seenNotice = null;
let tab = localStorage.getItem('dcn-remote-tab') || 'eingabe';
let dirty = false;      // Formular wird gerade bearbeitet: nicht überschreiben
let editFixture = null; // id des Spieltags, der geändert wird
let prepKey = '';       // zuletzt gezeichnete Daten (Spielplan/Aufstellung)
const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const fmtDate = (iso) => { const [y, m, d] = iso.split('-').map(Number); return `${WD[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${String(d).padStart(2, '0')}.${String(m).padStart(2, '0')}.`; };

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}

function toast(t) {
  document.querySelectorAll('.toast').forEach((x) => x.remove());
  const el = h('div', { class: 'toast' }, t.replace(' (vom Handy)', ''));
  document.body.append(el);
  setTimeout(() => el.remove(), 2200);
}

async function send(cmd) {
  try {
    const r = await fetch('/cmd', { method: 'POST', headers: { 'x-pin': pin, 'content-type': 'application/json' }, body: JSON.stringify(cmd) });
    if (r.status === 403) { logout('PIN stimmt nicht'); }
  } catch {
    toast('Keine Verbindung zum Scorer');
  }
}

function logout(msg) {
  localStorage.removeItem('dcn-remote-pin');
  pin = '';
  es?.close();
  renderLogin(msg);
}

function connect() {
  es?.close();
  es = new EventSource(`/events?pin=${encodeURIComponent(pin)}`);
  es.onopen = () => { conn.textContent = 'verbunden'; conn.classList.remove('off'); };
  es.onerror = async () => {
    conn.textContent = 'getrennt'; conn.classList.add('off');
    // Falsche PIN erkennt man nur per Abfrage.
    const r = await fetch(`/events?pin=${encodeURIComponent(pin)}`, { method: 'HEAD' }).catch(() => null);
    if (r && r.status === 403) logout('PIN stimmt nicht');
  };
  es.onmessage = (e) => {
    state = JSON.parse(e.data);
    if (state.notice && seenNotice !== null && state.notice.id !== seenNotice) toast(state.notice.text);
    seenNotice = state.notice?.id ?? 0;
    render();
  };
}

function renderLogin(msg) {
  const input = h('input', { type: 'tel', inputmode: 'numeric', maxlength: '4', placeholder: 'PIN', autocomplete: 'off' });
  const go = () => {
    if (!/^\d{4}$/.test(input.value)) return toast('Bitte die 4-stellige PIN vom Scorer eingeben');
    pin = input.value;
    localStorage.setItem('dcn-remote-pin', pin);
    connect();
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  app.replaceChildren(h('div', { class: 'login' },
    h('p', {}, 'Die PIN steht am Scorer unter Einstellungen → Fernbedienung.'),
    msg ? h('p', { class: 'msg' }, msg) : null,
    input,
    h('button', { class: 'big primary', onclick: go }, 'Verbinden')));
  input.focus();
}

function type(d) {
  if (entry.length >= 3) return;
  entry = entry === '0' ? d : entry + d;
  renderEntry();
}
function renderEntry() { const el = document.getElementById('entry'); if (el) el.textContent = entry || '0'; }
function ok() {
  const score = Number(entry || '0');
  entry = '';
  renderEntry();
  send({ type: 'visit', score });
}

function renderInput() {
  if (!state || state.kind !== 'game') {
    body.replaceChildren(h('div', { class: 'msg' }, state?.message || 'Am Scorer läuft gerade kein Spiel. Starte dort ein Spiel, dann geht es hier weiter.'));
  } else {
    const sides = h('div', { class: 'sides' }, state.sides.map((s) => h('div', { class: `side${s.active ? ' active' : ''}` },
      h('div', { class: 'n' }, s.name),
      h('div', { class: 'r' }, s.remaining ?? (s.winner ? 'Sieg' : '')),
      h('div', { class: 'm' }, `Legs ${s.legs} · Darts ${s.darts}`),
      h('div', { class: 'co' }, s.checkout ? s.checkout.join(' ') : ''))));
    const parts = [
      state.match ? h('div', { class: 'thrower' }, `${state.match.label} · Stand ${state.match.points[0]} : ${state.match.points[1]}`) : null,
      sides,
      h('div', { class: 'thrower' }, state.finished ? 'Spiel beendet' : `Leg ${state.legNumber}${state.playerToThrow ? ` · Am Board: ${state.playerToThrow}` : ''}`),
    ];
    if (!state.finished) {
      parts.push(
        h('div', { class: 'entry', id: 'entry' }, entry || '0'),
        h('div', { class: 'keys' },
          [7, 8, 9, 4, 5, 6, 1, 2, 3].map((n) => h('button', { onclick: () => type(String(n)) }, n)),
          h('button', { onclick: () => { entry = entry.slice(0, -1); renderEntry(); } }, '←'),
          h('button', { onclick: () => type('0') }, '0'),
          h('button', { class: 'ok', onclick: ok }, 'OK')),
        h('div', { class: 'quick' }, [26, 41, 45, 60, 81, 85, 100, 140].map((v) => h('button', { onclick: () => { entry = String(v); ok(); } }, v))));
    }
    parts.push(h('button', { class: 'big red', onclick: () => send({ type: 'undo' }) }, 'Rückgängig'));
    body.replaceChildren(...parts.filter(Boolean));
  }
}

function renderQuestion() {
  document.querySelector('.overlay')?.remove();
  if (state?.question) {
    const q = state.question;
    document.body.append(h('div', { class: 'overlay' }, h('div', { class: 'dialog' },
      h('h3', {}, q.title),
      q.text ? h('p', {}, q.text) : null,
      h('div', { class: 'choices' },
        q.options.map((o) => h('button', { class: o.primary ? 'primary' : '', onclick: () => send({ type: 'answer', value: o.value }) }, o.label)),
        q.cancel ? h('button', { onclick: () => send({ type: 'answer', value: null }) }, 'Abbrechen') : null))));
  }
}

const body = h('div', { class: 'body' });
const fill = (...items) => body.replaceChildren(...items.flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false));

function setTab(t) {
  tab = t;
  localStorage.setItem('dcn-remote-tab', t);
  dirty = false; editFixture = null; prepKey = '';
  render();
}

function render() {
  const tabs = h('nav', { class: 'tabs' }, [['eingabe', 'Eingabe'], ['spielplan', 'Spielplan'], ['aufstellung', 'Aufstellung']]
    .map(([k, l]) => h('button', { class: tab === k ? 'on' : '', onclick: () => setTab(k) }, l)));
  if (!app.contains(body) || !app.querySelector('nav.tabs')) app.replaceChildren(tabs, body);
  else app.querySelector('nav.tabs').replaceWith(tabs);
  if (tab === 'eingabe') renderInput();
  else {
    const key = JSON.stringify([tab, state?.prep, editFixture]);
    if (!dirty && key !== prepKey) { prepKey = key; tab === 'spielplan' ? renderFixtures() : renderLineup(); }
  }
  renderQuestion();
}

const markDirty = (el) => { el.addEventListener('input', () => { dirty = true; }); el.addEventListener('change', () => { dirty = true; }); return el; };
const group = (label, c) => h('div', { class: 'fld' }, h('span', {}, label), c.el);
const field = (label, el) => h('label', { class: 'fld' }, h('span', {}, label), markDirty(el));

const OWN_CLUB = '1.DC Neuwerk 1986 e.V.';
const OTHER = '\u0000other';

/** Auswahlliste (echtes Dropdown) mit Eintrag „anderer …“ für freie Eingabe. */
function choiceField(value, options, placeholder, otherLabel = '✎ anderer Name …') {
  const opts = [...new Set(options.filter(Boolean))];
  const input = markDirty(h('input', { type: 'text', value: value ?? '', placeholder }));
  if (!opts.length) return { el: input, get value() { return input.value.trim(); }, set value(v) { input.value = v; } };
  const free = Boolean(value) && !opts.includes(value);
  const sel = markDirty(h('select', {},
    h('option', { value: '' }, `– ${placeholder} wählen –`),
    opts.map((o) => h('option', { value: o }, o)),
    h('option', { value: OTHER }, otherLabel)));
  sel.value = free ? OTHER : (value ?? '');
  const sync = () => { input.hidden = sel.value !== OTHER; if (!input.hidden) input.focus(); };
  sel.addEventListener('change', sync);
  input.hidden = sel.value !== OTHER;
  return {
    el: h('div', { class: 'cf' }, sel, input),
    get value() { return sel.value === OTHER ? input.value.trim() : sel.value; },
    set value(v) { if (opts.includes(v)) { sel.value = v; } else if (v) { sel.value = OTHER; input.value = v; } else sel.value = ''; input.hidden = sel.value !== OTHER; },
  };
}
const clubOptions = (prep) => [OWN_CLUB, ...(prep?.clubs ?? [])];

function renderFixtures() {
  const prep = state?.prep;
  if (!prep) return body.replaceChildren(h('div', { class: 'msg' }, 'Warte auf Daten vom Scorer …'));
  const f = prep.fixtures.find((x) => x.id === editFixture) ?? null;
  const date = h('input', { type: 'date', value: f?.date ?? '' });
  const time = h('input', { type: 'time', value: f?.time ?? '19:30' });
  const team = choiceField(f?.team ?? '', prep.teams ?? [], 'Mannschaft', '✎ andere Mannschaft …');
  const home = choiceField(f?.home ?? OWN_CLUB, clubOptions(prep), 'Heimverein', '✎ anderer Verein …');
  const away = choiceField(f?.away ?? '', clubOptions(prep), 'Gastverein', '✎ anderer Verein …');
  const save = () => {
    dirty = false; editFixture = null; prepKey = '';
    send({ type: 'fixture:save', fixture: { id: f?.id, date: date.value, time: time.value, team: team.value, home: home.value, away: away.value } });
  };
  const next = prep.fixtures.filter((x) => x.date >= prep.today);
  const past = prep.fixtures.filter((x) => x.date < prep.today).reverse().slice(0, 5);
  const item = (x) => h('div', { class: `fx${x.id === editFixture ? ' on' : ''}` },
    h('div', {}, h('b', {}, fmtDate(x.date)), x.time ? ` ${x.time}` : '', x.team ? ` · ${x.team}` : ''),
    h('div', {}, `${x.home} – ${x.away}`),
    h('div', { class: 'fx-actions' },
      h('button', { onclick: () => { editFixture = x.id; dirty = false; prepKey = ''; render(); } }, 'Ändern'),
      !prep.match && !prep.busy ? h('button', { class: 'primary', onclick: () => { send({ type: 'match:create', fixtureId: x.id }); setTab('aufstellung'); } }, 'Begegnung anlegen') : null,
      h('button', { onclick: () => { if (confirm(`Spieltag löschen?\n${fmtDate(x.date)} ${x.home} – ${x.away}`)) send({ type: 'fixture:delete', id: x.id }); } }, 'Löschen')));
  fill(
    h('div', { class: 'card' },
      h('h3', {}, f ? 'Spieltag ändern' : 'Spieltag eintragen'),
      field('Datum', date), field('Uhrzeit', time), group('Unsere Mannschaft', team), group('Heimverein', home), group('Gastverein', away),
      h('div', { class: 'row2' },
        h('button', { onclick: () => { [home.value, away.value] = [away.value, home.value]; dirty = true; } }, '⇄ Heim/Gast tauschen'),
        h('button', { class: 'primary', onclick: save }, f ? 'Änderung speichern' : 'Speichern')),
      f ? h('button', { onclick: () => { editFixture = null; dirty = false; prepKey = ''; render(); } }, 'Abbrechen') : null),
    h('h3', {}, 'Nächste Spieltage'),
    next.length ? next.map(item) : h('p', { class: 'muted' }, 'keine'),
    past.length ? [h('h3', {}, 'Vergangene'), past.map(item)] : null);
}

function playerField(value, names, placeholder) {
  return choiceField(value, names, placeholder, '✎ anderer Spieler …');
}

function renderLineup() {
  const prep = state?.prep;
  if (!prep) return body.replaceChildren(h('div', { class: 'msg' }, 'Warte auf Daten vom Scorer …'));
  const m = prep.match;
  if (!m) {
    if (prep.busy) return body.replaceChildren(h('div', { class: 'msg' }, 'Am Scorer läuft gerade ein Einzelspiel. Danach kannst du hier eine Begegnung anlegen.'));
    const next = prep.fixtures.filter((x) => x.date >= prep.today);
    const home = choiceField(OWN_CLUB, clubOptions(prep), 'Heimverein', '✎ anderer Verein …');
    const away = choiceField('', clubOptions(prep), 'Gastverein', '✎ anderer Verein …');
    return fill(
      h('div', { class: 'msg small' }, 'Noch keine Begegnung offen.'),
      next.length ? h('div', { class: 'card' }, h('h3', {}, 'Aus dem Spielplan'),
        next.slice(0, 6).map((x) => h('button', { class: 'wide', onclick: () => send({ type: 'match:create', fixtureId: x.id }) }, `${fmtDate(x.date)} · ${x.home} – ${x.away}`))) : null,
      h('div', { class: 'card' }, h('h3', {}, 'Oder frei anlegen'),
        group('Heimverein', home), group('Gastverein', away),
        h('button', { class: 'primary wide', onclick: () => { dirty = false; send({ type: 'match:create', home: home.value, away: away.value }); } }, 'Begegnung anlegen')));
  }
  const blocks = m.blocks.map((b, bi) => {
    const rows = b.games.map((g) => {
      const n = b.type === 'double' ? 2 : 1;
      if (g.started) return { g, view: h('div', { class: 'lg started' }, h('b', {}, g.label), ` ${(g.homePlayers ?? []).join(' / ')} – ${(g.awayPlayers ?? []).join(' / ')} (läuft)`) };
      const hp = Array.from({ length: n }, (_, k) => playerField(g.homePlayers?.[k], m.homePlayers, `Heim ${k + 1}`));
      const ap = Array.from({ length: n }, (_, k) => playerField(g.awayPlayers?.[k], m.awayPlayers, `Gast ${k + 1}`));
      return { g, hp, ap, view: h('div', { class: 'lg' }, h('b', {}, g.label, h('small', { class: 'muted' }, `  · Anwurf ${g.starter === 1 ? 'Gast' : 'Heim'}`)),
        h('div', { class: 'lg-side' }, h('small', {}, 'Heim'), hp.map((x) => x.el)),
        h('div', { class: 'lg-side' }, h('small', {}, 'Gast'), ap.map((x) => x.el))) };
    });
    const save = () => {
      dirty = false; prepKey = '';
      send({ type: 'lineup:save', matchId: m.id, block: bi, rows: rows.filter((r) => r.hp).map((r) => ({
        i: r.g.i, homePlayers: r.hp.map((x) => x.value), awayPlayers: r.ap.map((x) => x.value)
      })) });
    };
    return h('div', { class: 'card' }, h('h3', {}, b.label), rows.map((r) => r.view),
      rows.some((r) => r.hp) ? h('button', { class: 'primary wide', onclick: save }, `${b.label} speichern`) : null);
  });
  fill(
    h('div', { class: 'mh' }, h('b', {}, `${m.home} – ${m.away}`), m.fixture ? h('div', { class: 'muted' }, `Spieltag ${fmtDate(m.fixture.date)}${m.fixture.team ? ` · ${m.fixture.team}` : ''}`) : null),
    blocks);
}

if (pin) connect(); else renderLogin();
