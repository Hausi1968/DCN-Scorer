<?php
// Verwaltung: Anmeldung der Admins, Ergebnisse korrigieren, ausblenden, löschen; Admins anlegen.
declare(strict_types=1);
require __DIR__ . '/../lib.php';

session_name('dcnadmin');
session_set_cookie_params(['httponly' => true, 'samesite' => 'Strict', 'secure' => !empty($_SERVER['HTTPS'])]);
session_start();
header('X-Frame-Options: DENY');

$db = dcn_db();
dcn_install($db);
$msg = $err = null;
$csrf = $_SESSION['csrf'] ??= bin2hex(random_bytes(16));
$user = $_SESSION['user'] ?? null;
$post = ($_SERVER['REQUEST_METHOD'] ?? '') === 'POST';
if ($post && !hash_equals($csrf, (string)($_POST['csrf'] ?? ''))) { http_response_code(400); exit('Formular abgelaufen. Bitte Seite neu laden.'); }
$action = $_POST['action'] ?? '';

function redirect(string $q = ''): never { header('Location: index.php' . $q); exit; }

// ---- Anmelden / Abmelden ----
if ($post && $action === 'login') {
    usleep(300_000); // bremst Passwort-Raten
    $q = $db->prepare('SELECT username, pw_hash FROM dcn_admins WHERE username = ?');
    $q->execute([trim((string)($_POST['username'] ?? ''))]);
    $a = $q->fetch();
    if ($a && password_verify((string)($_POST['password'] ?? ''), $a['pw_hash'])) {
        session_regenerate_id(true);
        $_SESSION['user'] = $a['username'];
        redirect();
    }
    $err = 'Benutzername oder Passwort falsch.';
}
if ($post && $action === 'logout') { $_SESSION = []; session_destroy(); redirect(); }

$hasAdmins = (int)$db->query('SELECT COUNT(*) FROM dcn_admins')->fetchColumn() > 0;

if (!$user) {
    ?><!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>DCN-Scorer Verwaltung</title><link rel="stylesheet" href="../style.css"></head><body>
    <h1>DCN-Scorer · Verwaltung</h1>
    <?php if ($err): ?><div class="err"><?= e($err) ?></div><?php endif; ?>
    <?php if (!$hasAdmins): ?><div class="err">Noch kein Admin angelegt. Bitte zuerst <b>install.php</b> aufrufen.</div><?php endif; ?>
    <form method="post" class="box"><input type="hidden" name="csrf" value="<?= e($csrf) ?>"><input type="hidden" name="action" value="login">
      <p><label>Benutzer<br><input name="username" autocomplete="username" required></label></p>
      <p><label>Passwort<br><input name="password" type="password" autocomplete="current-password" required></label></p>
      <button class="btn">Anmelden</button></form></body></html><?php
    exit;
}

// ---- Aktionen (angemeldet) ----
try {
    if ($post && $action === 'hide') {
        $id = (string)$_POST['id']; $h = (int)!empty($_POST['hidden']);
        $db->prepare('UPDATE dcn_matches SET hidden = ? WHERE id = ?')->execute([$h, $id]);
        dcn_log($db, $user, $id, $h ? 'ausgeblendet' : 'wieder angezeigt');
        redirect();
    }
    if ($post && $action === 'delete') {
        $id = (string)$_POST['id'];
        $db->prepare('DELETE FROM dcn_games WHERE match_id = ?')->execute([$id]);
        $db->prepare('DELETE FROM dcn_matches WHERE id = ?')->execute([$id]);
        dcn_log($db, $user, $id, 'gelöscht');
        redirect('?msg=geloescht');
    }
    if ($post && $action === 'save') {
        $id = (string)$_POST['id'];
        $db->beginTransaction();
        $db->prepare('UPDATE dcn_matches SET home_club=?, home_team=?, away_club=?, away_team=?, corrected_by=?, corrected_at=? WHERE id=?')->execute([
            dcn_str($_POST['home_club'] ?? null, 120), dcn_str($_POST['home_team'] ?? null, 40),
            dcn_str($_POST['away_club'] ?? null, 120), dcn_str($_POST['away_team'] ?? null, 40), $user, dcn_now(), $id]);
        $changes = [];
        $cur = $db->prepare('SELECT * FROM dcn_games WHERE match_id = ? AND idx = ?');
        $upd = $db->prepare('UPDATE dcn_games SET home_players=?, away_players=?, legs_home=?, legs_away=?, winner=?, corrected=1 WHERE match_id=? AND idx=?');
        foreach ((array)($_POST['g'] ?? []) as $idx => $g) {
            $cur->execute([$id, (int)$idx]);
            $old = $cur->fetch();
            if (!$old) continue;
            $lh = max(0, (int)($g['legs_home'] ?? 0)); $la = max(0, (int)($g['legs_away'] ?? 0));
            $hp = mb_substr(trim((string)($g['home_players'] ?? '')), 0, 255); $ap = mb_substr(trim((string)($g['away_players'] ?? '')), 0, 255);
            if ($lh === (int)$old['legs_home'] && $la === (int)$old['legs_away'] && $hp === $old['home_players'] && $ap === $old['away_players']) continue;
            if ($lh === $la) throw new RuntimeException($old['label'] . ': Legs dürfen nicht gleich sein.');
            $upd->execute([$hp, $ap, $lh, $la, $lh > $la ? 0 : 1, $id, (int)$idx]);
            $changes[] = "{$old['label']}: {$old['legs_home']}:{$old['legs_away']} → $lh:$la";
        }
        dcn_recalc($db, $id);
        dcn_log($db, $user, $id, 'korrigiert' . ($changes ? ' (' . implode(', ', $changes) . ')' : ''));
        $db->commit();
        redirect('?id=' . urlencode($id) . '&msg=gespeichert');
    }
    if ($post && $action === 'add_admin') {
        $name = trim((string)($_POST['username'] ?? '')); $pw = (string)($_POST['password'] ?? '');
        if (!preg_match('/^[A-Za-z0-9._-]{3,60}$/', $name)) throw new RuntimeException('Benutzername: 3–60 Zeichen, nur Buchstaben, Ziffern, . _ -');
        if (strlen($pw) < 10) throw new RuntimeException('Passwort: mindestens 10 Zeichen.');
        $db->prepare('INSERT INTO dcn_admins (username, pw_hash, created_at) VALUES (?,?,?)')->execute([$name, password_hash($pw, PASSWORD_DEFAULT), dcn_now()]);
        dcn_log($db, $user, null, "Admin $name angelegt");
        redirect('?admins=1&msg=admin');
    }
    if ($post && $action === 'password') {
        $pw = (string)($_POST['password'] ?? '');
        if (strlen($pw) < 10) throw new RuntimeException('Passwort: mindestens 10 Zeichen.');
        $db->prepare('UPDATE dcn_admins SET pw_hash = ? WHERE username = ?')->execute([password_hash($pw, PASSWORD_DEFAULT), $user]);
        redirect('?admins=1&msg=passwort');
    }
    if ($post && $action === 'del_admin') {
        $name = (string)($_POST['username'] ?? '');
        if ($name === $user) throw new RuntimeException('Sich selbst kann man nicht löschen.');
        $db->prepare('DELETE FROM dcn_admins WHERE username = ?')->execute([$name]);
        dcn_log($db, $user, null, "Admin $name gelöscht");
        redirect('?admins=1');
    }
} catch (Throwable $ex) {
    if ($db->inTransaction()) $db->rollBack();
    $err = $ex instanceof RuntimeException ? $ex->getMessage() : 'Fehler beim Speichern.';
    if (!($ex instanceof RuntimeException)) error_log('DCN-Scorer Admin: ' . $ex->getMessage());
}
$msgs = ['gespeichert' => 'Korrektur gespeichert.', 'geloescht' => 'Ergebnis gelöscht.', 'admin' => 'Admin angelegt.', 'passwort' => 'Passwort geändert.'];
$msg = $msgs[$_GET['msg'] ?? ''] ?? null;
$form = fn(string $action, string $inner, string $confirm = '') =>
    '<form method="post" style="display:inline"' . ($confirm ? ' onsubmit="return confirm(\'' . e($confirm) . '\')"' : '') . '><input type="hidden" name="csrf" value="' . e($csrf) . '"><input type="hidden" name="action" value="' . e($action) . '">' . $inner . '</form>';
?><!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>DCN-Scorer Verwaltung</title><link rel="stylesheet" href="../style.css"></head><body>
<h1>DCN-Scorer · Verwaltung</h1>
<p><a href="index.php">Ergebnisse</a> · <a href="?admins=1">Admins</a> · angemeldet als <b><?= e($user) ?></b>
  <?= $form('logout', '<button class="btn grey">Abmelden</button>') ?></p>
<?php if ($msg): ?><div class="msg"><?= e($msg) ?></div><?php endif; ?>
<?php if ($err): ?><div class="err"><?= e($err) ?></div><?php endif; ?>

<?php if (!empty($_GET['admins'])): ?>
  <h2>Admins</h2>
  <table><tr><th>Benutzer</th><th>seit</th><th></th></tr>
  <?php foreach ($db->query('SELECT username, created_at FROM dcn_admins ORDER BY username') as $a): ?>
    <tr><td><?= e($a['username']) ?></td><td><?= e(dcn_local($a['created_at'])) ?></td>
      <td><?= $a['username'] === $user ? '' : $form('del_admin', '<input type="hidden" name="username" value="' . e($a['username']) . '"><button class="btn red">Löschen</button>', 'Admin wirklich löschen?') ?></td></tr>
  <?php endforeach; ?></table>
  <div class="box"><b>Neuer Admin</b><br><?= $form('add_admin', '<input name="username" placeholder="Benutzer" required> <input name="password" type="password" placeholder="Passwort (mind. 10 Zeichen)" required> <button class="btn">Anlegen</button>') ?></div>
  <div class="box"><b>Eigenes Passwort ändern</b><br><?= $form('password', '<input name="password" type="password" placeholder="Neues Passwort" required> <button class="btn">Ändern</button>') ?></div>
  <h2>Protokoll</h2>
  <table><tr><th>Zeit</th><th>Wer</th><th>Was</th></tr>
  <?php foreach ($db->query('SELECT * FROM dcn_log ORDER BY id DESC LIMIT 50') as $l): ?>
    <tr><td><?= e(dcn_local($l['at'])) ?></td><td><?= e($l['who']) ?></td><td><?= e($l['text']) ?> <span class="muted"><?= e($l['match_id']) ?></span></td></tr>
  <?php endforeach; ?></table>

<?php elseif (isset($_GET['id'])):
    $q = $db->prepare('SELECT * FROM dcn_matches WHERE id = ?'); $q->execute([(string)$_GET['id']]); $m = $q->fetch();
    if (!$m): ?><p>Nicht gefunden.</p><?php else:
    $g = $db->prepare('SELECT * FROM dcn_games WHERE match_id = ? ORDER BY idx'); $g->execute([$m['id']]); ?>
  <h2>Korrigieren</h2>
  <p class="muted">Stand <?= (int)$m['points_home'] ?>:<?= (int)$m['points_away'] ?> Punkte, Legs <?= (int)$m['legs_home'] ?>:<?= (int)$m['legs_away'] ?> · gespielt <?= e(dcn_local($m['played_at'])) ?>
    <?= $m['corrected_by'] ? ' · zuletzt korrigiert von ' . e($m['corrected_by']) . ' am ' . e(dcn_local($m['corrected_at'])) : '' ?></p>
  <form method="post"><input type="hidden" name="csrf" value="<?= e($csrf) ?>"><input type="hidden" name="action" value="save"><input type="hidden" name="id" value="<?= e($m['id']) ?>">
    <div class="box">Heim: <input name="home_club" value="<?= e($m['home_club']) ?>"> Mannschaft <input name="home_team" value="<?= e($m['home_team']) ?>" size="6">
      &nbsp; Gast: <input name="away_club" value="<?= e($m['away_club']) ?>"> Mannschaft <input name="away_team" value="<?= e($m['away_team']) ?>" size="6"></div>
    <table><tr><th>Spiel</th><th>Heim-Spieler</th><th class="num">Legs</th><th>Gast-Spieler</th><th></th></tr>
    <?php foreach ($g as $x): $i = (int)$x['idx']; ?>
      <tr><td><?= e($x['label']) ?></td>
        <td><input name="g[<?= $i ?>][home_players]" value="<?= e($x['home_players']) ?>"></td>
        <td class="num"><input class="n" type="number" min="0" name="g[<?= $i ?>][legs_home]" value="<?= (int)$x['legs_home'] ?>"> :
          <input class="n" type="number" min="0" name="g[<?= $i ?>][legs_away]" value="<?= (int)$x['legs_away'] ?>"></td>
        <td><input name="g[<?= $i ?>][away_players]" value="<?= e($x['away_players']) ?>"></td>
        <td class="muted"><?= $x['corrected'] ? 'korrigiert' : '' ?></td></tr>
    <?php endforeach; ?></table>
    <button class="btn">Speichern</button> <a class="btn grey" href="index.php">Zurück</a>
    <p class="muted">Korrigierte Spiele werden später vom Scorer nicht mehr überschrieben. Der Sieger ergibt sich aus den Legs.</p>
  </form>
  <?php endif; ?>

<?php else:
    $rows = $db->query('SELECT id, kind, played_at, home_club, home_team, away_club, away_team, points_home, points_away, legs_home, legs_away, finished, hidden, corrected_by FROM dcn_matches ORDER BY played_at DESC LIMIT 200')->fetchAll(); ?>
  <table><tr><th>Datum</th><th>Begegnung</th><th class="num">Punkte</th><th class="num">Legs</th><th>Status</th><th></th></tr>
  <?php if (!$rows): ?><tr><td colspan="6">Noch keine Ergebnisse übertragen.</td></tr><?php endif; ?>
  <?php foreach ($rows as $m): ?>
    <tr<?= $m['hidden'] ? ' style="opacity:.5"' : '' ?>><td><?= e(dcn_local($m['played_at'])) ?></td>
      <td><?= $m['kind'] === 'match' ? e(trim($m['home_club'] . ' ' . $m['home_team']) . ' – ' . trim($m['away_club'] . ' ' . $m['away_team'])) : 'Einzelspiel' ?></td>
      <td class="num"><?= (int)$m['points_home'] ?>:<?= (int)$m['points_away'] ?></td><td class="num"><?= (int)$m['legs_home'] ?>:<?= (int)$m['legs_away'] ?></td>
      <td><?= $m['finished'] ? 'beendet' : 'läuft' ?><?= $m['hidden'] ? ', ausgeblendet' : '' ?><?= $m['corrected_by'] ? ', korrigiert' : '' ?></td>
      <td><a class="btn" href="?id=<?= urlencode($m['id']) ?>">Korrigieren</a>
        <?= $form('hide', '<input type="hidden" name="id" value="' . e($m['id']) . '"><input type="hidden" name="hidden" value="' . ($m['hidden'] ? '' : '1') . '"><button class="btn grey">' . ($m['hidden'] ? 'Anzeigen' : 'Ausblenden') . '</button>') ?>
        <?= $form('delete', '<input type="hidden" name="id" value="' . e($m['id']) . '"><button class="btn red">Löschen</button>', 'Ergebnis endgültig löschen?') ?></td></tr>
  <?php endforeach; ?></table>
<?php endif; ?>
</body></html>
