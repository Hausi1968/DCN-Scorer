// Holt den Inhalt der Seite regelmäßig neu, ohne die Seite neu zu laden.
(function () {
  var me = document.currentScript;
  var ziel = document.getElementById(me.getAttribute('data-ziel'));
  var ms = (Number(me.getAttribute('data-sekunden')) || 20) * 1000;
  function laden() {
    if (document.hidden) return; // Tab im Hintergrund: nichts holen
    var url = location.pathname + location.search + (location.search ? '&' : '?') + 'teil=1';
    fetch(url, { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.text() : null; })
      .then(function (html) { if (html !== null && html !== ziel.innerHTML) ziel.innerHTML = html; })
      .catch(function () { /* kurz kein Netz: beim nächsten Mal wieder */ });
  }
  setInterval(laden, ms);
  document.addEventListener('visibilitychange', laden);
})();
