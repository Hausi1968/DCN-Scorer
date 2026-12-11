// Fernbedienung im Browser (Handy/PC): zeigt den Spielstand und schickt Eingaben an den Scorer.
const app = document.getElementById('app');
const conn = document.getElementById('conn');
let pin = localStorage.getItem('dcn-remote-pin') || '';
let state = null;
let entry = '';
let es = null;
let seenNotice = null;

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
  const el = h('div', { class: 'toast' }, t);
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

function render() {
  if (!state || state.kind !== 'game') {
    app.replaceChildren(h('div', { class: 'msg' }, state?.message || 'Am Scorer läuft gerade kein Spiel. Starte dort ein Spiel, dann geht es hier weiter.'));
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
    app.replaceChildren(...parts.filter(Boolean));
  }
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

if (pin) connect(); else renderLogin();
