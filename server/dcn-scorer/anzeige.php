<?php
// Anzeige für die Homepage (Joomla): als iframe einbinden.
//   anzeige.php                 → die letzten Ergebnisse
//   anzeige.php?anzahl=10       → Anzahl
//   anzeige.php?mannschaft=C2   → nur eine Mannschaft
//   anzeige.php?id=…            → eine Begegnung mit allen Spielen
//   …&format=json               → Daten für andere Programme (z. B. Vereins-App)
// Die Seite holt sich alle 20 Sekunden selbst neue Daten, ohne neu zu laden.
declare(strict_types=1);
require __DIR__ . '/lib.php';

$cfg = dcn_config();
$db = dcn_db();
dcn_install($db);
$own = $cfg['own_club'] ?? '';
$json = ($_GET['format'] ?? '') === 'json';
$id = isset($_GET['id']) && is_string($_GET['id']) ? $_GET['id'] : null;

if ($id !== null) {
    $m = $db->prepare('SELECT * FROM dcn_matches WHERE id = ? AND hidden = 0');
    $m->execute([$id]);
    $match = $m->fetch();
    $games = [];
    if ($match) {
        $g = $db->prepare('SELECT * FROM dcn_games WHERE match_id = ? ORDER BY idx');
        $g->execute([$id]);
        $games = $g->fetchAll();
    }
    if ($json) {
        header('Content-Type: application/json; charset=utf-8');
        header('Access-Control-Allow-Origin: *');
        if (!$match) { http_response_code(404); echo '{"ok":false}'; exit; }
        unset($match['payload']);
        foreach ($games as &$x) { $x['stats'] = json_decode((string)$x['stats'], true); }
        echo json_encode(['ok' => true, 'match' => $match, 'games' => $games], JSON_UNESCAPED_UNICODE);
        exit;
    }
} else {
    $n = max(1, min(100, (int)($_GET['anzahl'] ?? 20)));
    $team = isset($_GET['mannschaft']) && is_string($_GET['mannschaft']) ? $_GET['mannschaft'] : null;
    $sql = 'SELECT id, kind, played_at, home_club, home_team, away_club, away_team, points_home, points_away, legs_home, legs_away, games_total, finished, result FROM dcn_matches WHERE hidden = 0';
    $args = [];
    if ($team) { $sql .= ' AND (home_team = ? OR away_team = ?)'; $args = [$team, $team]; }
    $sql .= ' ORDER BY played_at DESC LIMIT ' . $n;
    $q = $db->prepare($sql);
    $q->execute($args);
    $list = $q->fetchAll();
    if ($json) {
        header('Content-Type: application/json; charset=utf-8');
        header('Access-Control-Allow-Origin: *');
        echo json_encode(['ok' => true, 'matches' => $list], JSON_UNESCAPED_UNICODE);
        exit;
    }
}

function side_name(array $m, string $side): string {
    $club = $m[$side . '_club'] ?? '';
    $team = $m[$side . '_team'] ?? '';
    return trim($club . ($team ? " ($team)" : ''));
}
$self = strtok($_SERVER['REQUEST_URI'] ?? 'anzeige.php', '?');
ob_start();
?>
<?php if ($id !== null): ?>
  <p><a href="<?= e($self) ?>">← alle Ergebnisse</a></p>
  <?php if (!$match): ?><p>Ergebnis nicht gefunden.</p><?php else: ?>
    <?php if ($match['kind'] === 'match'): ?>
      <h1><?= e(side_name($match, 'home')) ?> – <?= e(side_name($match, 'away')) ?></h1>
      <div class="box"><b style="font-size:22px"><?= (int)$match['points_home'] ?> : <?= (int)$match['points_away'] ?></b>
        &nbsp; Legs <?= (int)$match['legs_home'] ?> : <?= (int)$match['legs_away'] ?>
        <div class="muted"><?= e(dcn_local($match['played_at'])) ?> · <?= $match['finished'] ? ($match['result'] === 'draw' ? 'Unentschieden' : 'Endstand') : 'läuft (' . count($games) . ' von ' . (int)$match['games_total'] . ' Spielen)' ?><?= $match['corrected_by'] ? ' · nachträglich korrigiert' : '' ?></div></div>
    <?php else: ?>
      <h1>Einzelspiel</h1><p class="muted"><?= e(dcn_local($match['played_at'])) ?></p>
    <?php endif; ?>
    <table>
      <tr><th>Spiel</th><th>Heim</th><th class="num">Legs</th><th>Gast</th><th class="num">Ø Heim</th><th class="num">Ø Gast</th></tr>
      <?php foreach ($games as $g): ?>
        <tr><td><?= e($g['label']) ?></td>
          <td class="<?= $g['winner'] === 0 || $g['winner'] === '0' ? 'win' : '' ?>"><?= e($g['home_players']) ?></td>
          <td class="num"><?= (int)$g['legs_home'] ?> : <?= (int)$g['legs_away'] ?></td>
          <td class="<?= $g['winner'] === 1 || $g['winner'] === '1' ? 'win' : '' ?>"><?= e($g['away_players']) ?></td>
          <td class="num"><?= $g['avg_home'] !== null ? number_format((float)$g['avg_home'], 2, ',', '') : '' ?></td>
          <td class="num"><?= $g['avg_away'] !== null ? number_format((float)$g['avg_away'], 2, ',', '') : '' ?></td></tr>
      <?php endforeach; ?>
    </table>
    <?php
      $hl = [];
      foreach ($games as $g) {
          $st = json_decode((string)$g['stats'], true) ?: [];
          foreach ($st['highlights'] ?? [] as $h) $hl[] = $h + ['game' => $g['label']];
      }
      $labels = ['180' => '180er', 'highFinish' => 'High Finish', 'shortLeg' => 'Short Leg'];
    ?>
    <?php if ($hl): ?>
      <h2>Bestleistungen</h2>
      <table><tr><th>Art</th><th>Spieler</th><th class="num">Wert</th><th>Spiel</th></tr>
      <?php foreach ($hl as $h): ?>
        <tr><td><?= e($labels[$h['type']] ?? $h['type']) ?></td><td><?= e($h['player'] ?? '') ?></td>
          <td class="num"><?= e(($h['value'] ?? '') . ($h['type'] === 'shortLeg' ? ' Darts' : '')) ?></td><td><?= e($h['game']) ?></td></tr>
      <?php endforeach; ?></table>
    <?php endif; ?>
  <?php endif; ?>
<?php else: ?>
  <table>
    <tr><th>Datum</th><th>Heim</th><th class="num">Punkte</th><th>Gast</th><th class="num">Legs</th></tr>
    <?php if (!$list): ?><tr><td colspan="5">Noch keine Ergebnisse.</td></tr><?php endif; ?>
    <?php foreach ($list as $m): ?>
      <?php if ($m['kind'] === 'match') {
          $home = side_name($m, 'home'); $away = side_name($m, 'away');
      } else {
          $gq = $db->prepare('SELECT home_players, away_players FROM dcn_games WHERE match_id = ? ORDER BY idx LIMIT 1');
          $gq->execute([$m['id']]); $gg = $gq->fetch() ?: ['home_players' => '', 'away_players' => ''];
          $home = $gg['home_players']; $away = $gg['away_players'];
      } ?>
      <tr class="<?= ($own && ($m['home_club'] === $own || $m['away_club'] === $own)) ? 'own' : '' ?>">
        <td><a href="?id=<?= urlencode($m['id']) ?>"><?= e(dcn_local($m['played_at'], 'd.m.Y')) ?></a></td>
        <td class="<?= $m['result'] === 'home' ? 'win' : '' ?>"><?= e($home) ?></td>
        <td class="num"><a href="?id=<?= urlencode($m['id']) ?>"><?= (int)$m['points_home'] ?> : <?= (int)$m['points_away'] ?></a><?= $m['finished'] ? '' : ' <span class="muted">läuft</span>' ?></td>
        <td class="<?= $m['result'] === 'away' ? 'win' : '' ?>"><?= e($away) ?></td>
        <td class="num"><?= (int)$m['legs_home'] ?> : <?= (int)$m['legs_away'] ?></td></tr>
    <?php endforeach; ?>
  </table>
<?php endif;
$inhalt = ob_get_clean();
header('Cache-Control: no-store');
if (isset($_GET['teil'])) { echo $inhalt; exit; } // nur der Inhalt, für die automatische Aktualisierung
?><!DOCTYPE html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Ergebnisse</title><link rel="stylesheet" href="style.css"></head><body>
<?php if ($id === null): ?><script>
// Eingebettet in eine Joomla-Seite, deren Adresse ?id=… trägt (Link aus der kleinen Anzeige): dieses Spiel zeigen.
try { var pid = new URLSearchParams(window.parent.location.search).get('id'); if (window.parent !== window && pid) location.replace('?id=' + encodeURIComponent(pid)); } catch (e) {}
</script><?php endif; ?>
<div id="inhalt"><?= $inhalt ?></div>
<script src="aktualisieren.js" data-ziel="inhalt" data-sekunden="20"></script>
</body></html>
