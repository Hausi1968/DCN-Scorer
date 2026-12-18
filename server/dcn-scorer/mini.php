<?php
// Kleine Anzeige für die rechte Navigation in Joomla (als iframe):
//   Spieltag + Klasse / Heim-Mannschaft / Stand / Gast – Klick öffnet die Anzeige dieses Spiels.
//   mini.php                → laufende Begegnung, sonst „Aktuell kein Ligaspiel im Gange“
//   mini.php?mannschaft=C2  → nur diese Mannschaft
//   mini.php?mit_letztem=1  → ohne laufendes Spiel unter dem Hinweis das letzte Spiel zeigen
//   mini.php?ziel=…         → Adresse der Joomla-Seite mit der großen Anzeige (sonst anzeige.php)
// Aktualisiert sich alle 20 Sekunden selbst.
declare(strict_types=1);
require __DIR__ . '/lib.php';

$db = dcn_db();
dcn_install($db);
$team = isset($_GET['mannschaft']) && is_string($_GET['mannschaft']) && $_GET['mannschaft'] !== '' ? $_GET['mannschaft'] : null;
$where = 'hidden = 0 AND kind = \'match\'' . ($team ? ' AND (home_team = ? OR away_team = ?)' : '');
$args = $team ? [$team, $team] : [];
// Läuft gerade etwas (in den letzten 12 Stunden)? Sonst das letzte Ergebnis.
$q = $db->prepare("SELECT * FROM dcn_matches WHERE $where AND finished = 0 AND received_at >= ? ORDER BY received_at DESC LIMIT 1");
$q->execute([...$args, gmdate('Y-m-d H:i:s', time() - 12 * 3600)]);
$m = $q->fetch();
$live = (bool)$m;
if (!$m && !empty($_GET['mit_letztem'])) {
    $q = $db->prepare("SELECT * FROM dcn_matches WHERE $where ORDER BY played_at DESC LIMIT 1");
    $q->execute($args);
    $m = $q->fetch();
}
$ziel = isset($_GET['ziel']) && is_string($_GET['ziel']) && preg_match('~^(https?://|/)~', $_GET['ziel']) ? $_GET['ziel'] : 'anzeige.php';
$name = fn(string $side) => trim(($m[$side . '_club'] ?? '') . (($m[$side . '_team'] ?? '') ? ' ' . $m[$side . '_team'] : ''));

ob_start();
if (!$live): ?>
  <div class="zeile hinweis">Aktuell kein Ligaspiel im Gange</div>
<?php endif;
if ($m):
  // Kopfzeile: Spieltag und Klasse (aus dem Spielplan des Scorers)
  $pl = json_decode((string)$m['payload'], true) ?: [];
  $klasse = $pl['klasse'] ?? $pl['fixture']['team'] ?? ($m['home_team'] ?: $m['away_team']);
  $tag = !empty($pl['fixture']['date']) ? date('d.m.Y', strtotime($pl['fixture']['date'])) : dcn_local($m['played_at'], 'd.m.Y');
  $href = $ziel . (str_contains($ziel, '?') ? '&' : '?') . 'id=' . urlencode($m['id']); ?>
  <a href="<?= e($href) ?>" target="_top">
    <div class="zeile kopf"><?= $live ? '' : 'Letztes Spiel · ' ?>Spieltag <?= e($tag) ?><?= $klasse ? ' · Klasse ' . e($klasse) : '' ?></div>
    <div class="zeile<?= $m['result'] === 'home' ? ' sieg' : '' ?>"><?= e($name('home')) ?></div>
    <div class="zeile stand"><?= (int)$m['points_home'] ?> : <?= (int)$m['points_away'] ?><?= $live ? ' <span class="live">live</span>' : '' ?></div>
    <div class="zeile<?= $m['result'] === 'away' ? ' sieg' : '' ?>"><?= e($name('away')) ?></div>
  </a>
<?php endif;
$inhalt = ob_get_clean();
header('Cache-Control: no-store');
if (isset($_GET['teil'])) { echo $inhalt; exit; }
?><!DOCTYPE html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Ergebnis</title>
<style>
  body { margin: 0; padding: 4px 6px; font-family: Arial, Helvetica, sans-serif; font-size: 15px; color: #212529; background: transparent; }
  a { color: inherit; text-decoration: none; display: block; }
  a:hover .stand { text-decoration: underline; }
  .zeile { line-height: 1.5; overflow-wrap: anywhere; } /* lange Vereinsnamen umbrechen statt abschneiden */
  .stand { font-weight: bold; color: #83242B; font-size: 17px; }
  .sieg { color: #008511; font-weight: bold; }
  .live { font-size: 11px; font-weight: normal; color: #fff; background: #711410; padding: 1px 5px; border-radius: 3px; vertical-align: middle; }
  .kopf { font-size: 12px; color: #6c757d; }
  .hinweis { font-weight: bold; color: #83242B; padding-bottom: 4px; }
  .muted { color: #6c757d; }
</style></head><body>
<div id="inhalt"><?= $inhalt ?></div>
<script src="aktualisieren.js" data-ziel="inhalt" data-sekunden="20"></script>
<script>
// Höhe des iframes in Joomla an den Inhalt anpassen (gleiche Domain), damit nichts abgeschnitten wird.
// Gemessen wird nur der Inhalt selbst, nie die Fensterhöhe – sonst wächst das iframe immer weiter.
(function () {
  var box = document.getElementById('inhalt');
  var last = 0;
  function fit() {
    try {
      var f = window.frameElement;
      if (!f) return;
      var cs = getComputedStyle(document.body);
      var h = Math.ceil(box.getBoundingClientRect().height + parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom));
      if (h !== last) { last = h; f.style.height = h + 'px'; }
    } catch (e) {}
  }
  fit();
  if (window.ResizeObserver) new ResizeObserver(fit).observe(box);
  else new MutationObserver(fit).observe(box, { childList: true, subtree: true });
})();
</script>
</body></html>
