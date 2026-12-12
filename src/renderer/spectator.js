// Zuschauerfenster: zeigt den Stand groß an. Bekommt die Daten vom Hauptfenster.
const view = document.getElementById('sp-view');
const matchEl = document.getElementById('sp-match');

// Logo und Überschrift-Grafik: fehlt die Datei, Text bzw. nichts anzeigen.
const broken = (img) => img.complete && img.naturalWidth === 0;
const onMissing = (img, fn) => { if (broken(img)) fn(); else img.addEventListener('error', fn); };
document.querySelectorAll('img[data-hide-on-error]').forEach((img) => onMissing(img, () => (img.hidden = true)));
document.querySelectorAll('img[data-fallback-text]').forEach((img) => onMissing(img, () => {
  img.hidden = true;
  document.querySelector('.title-text').hidden = false;
}));

function h(tag, cls, ...children) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  for (const c of children.flat(Infinity)) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}

function render(s) {
  matchEl.textContent = '';
  if (!s || s.kind === 'idle') {
    view.replaceChildren(h('div', 'sp-idle', 'Gut Darts!'));
    return;
  }
  if (s.kind === 'match') {
    view.replaceChildren(h('div', 'sp-idle', `${s.home} – ${s.away}`, h('div', 'score', `${s.points[0]} : ${s.points[1]}`), `Legs ${s.legs[0]} : ${s.legs[1]}`));
    return;
  }
  if (s.match) matchEl.textContent = `${s.match.label} · ${s.match.home} ${s.match.points[0]} : ${s.match.points[1]} ${s.match.away}`;
  const sides = s.sides.map((side, i) => h('section', `sp-side ${side.active ? 'active' : ''}`,
    h('div', 'sp-name', side.name, side.starter ? '●' : ''),
    h('div', 'sp-thrower', side.active && side.players.length > 1 ? s.playerToThrow : side.players.length > 1 ? side.players.join(' / ') : ''),
    h('div', 'sp-remaining', side.remaining ?? (s.winner === i ? 'Sieg' : '')),
    h('div', 'sp-legs', `${s.showSets ? `Sets ${side.sets} · ` : ''}Legs ${side.legs} · Darts ${side.darts}`),
    h('div', 'sp-checkout', side.checkout ? side.checkout.join('  ') : ''),
    side.stats.length ? h('dl', 'sp-stats', side.stats.map((st) => st.legValue !== undefined
      ? [h('dt', '', `${st.label} (Leg)`), h('dd', '', st.legValue), h('dt', '', `${st.label} (Spiel)`), h('dd', '', st.value)]
      : [h('dt', '', st.label), h('dd', '', st.value)])) : null));
  const last = s.legVisits.slice(-6).map((v) => `${v.player}: ${v.bust ? 'überworfen' : v.score}`).join(' · ');
  const parts = [
    h('div', 'sp-format', h('span', '', s.format), h('span', '', s.finished ? 'Spiel beendet' : `Leg ${s.legNumber}`)),
    h('div', 'sp-sides', sides),
  ];
  if (last) parts.push(h('div', 'sp-history', last));
  view.replaceChildren(...parts);
  fit();
}

/** Inhalt so weit verkleinern, dass alles ohne Scrollen ins Fenster passt (auch nach Größenänderung). */
const root = document.documentElement;
const overflows = () => {
  const els = [root, view, ...view.querySelectorAll('.sp-side, .sp-sides, .sp-history')];
  return els.some((el) => el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1);
};
function fit() {
  const vh = window.innerHeight / 100;
  let k = 1;
  root.style.setProperty('--u', `${vh}px`);
  // Schrittweise verkleinern; Untergrenze, damit es lesbar bleibt.
  while (overflows() && k > 0.3) {
    k -= 0.04;
    root.style.setProperty('--u', `${(vh * k).toFixed(2)}px`);
  }
}
let resizeTimer = null;
window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(fit, 50); });

render(null);
window.dcn?.onSpectatorState(render);
