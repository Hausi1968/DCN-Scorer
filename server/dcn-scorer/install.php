<?php
// Einrichtung: legt die Tabellen an und den ersten Admin. Danach diese Datei vom Webspace löschen.
declare(strict_types=1);
require __DIR__ . '/lib.php';

$out = []; $ok = false;
try {
    $db = dcn_db();
    dcn_install($db);
    $out[] = '✔ Datenbank erreichbar, Tabellen angelegt.';
    $cfg = dcn_config();
    $out[] = strlen($cfg['api_key'] ?? '') >= 24 && !str_contains($cfg['api_key'], 'HIER-') ? '✔ Schlüssel für den Scorer ist eingetragen.'
        : '✘ In config.php bei api_key einen langen Schlüssel eintragen, z. B.: ' . bin2hex(random_bytes(18));
    $hasAdmins = (int)$db->query('SELECT COUNT(*) FROM dcn_admins')->fetchColumn() > 0;
    if (!$hasAdmins && ($_SERVER['REQUEST_METHOD'] ?? '') === 'POST') {
        $name = trim((string)($_POST['username'] ?? '')); $pw = (string)($_POST['password'] ?? '');
        if (!preg_match('/^[A-Za-z0-9._-]{3,60}$/', $name) || strlen($pw) < 10) $out[] = '✘ Benutzername 3–60 Zeichen, Passwort mindestens 10 Zeichen.';
        else {
            $db->prepare('INSERT INTO dcn_admins (username, pw_hash, created_at) VALUES (?,?,?)')->execute([$name, password_hash($pw, PASSWORD_DEFAULT), dcn_now()]);
            $hasAdmins = true;
        }
    }
    $out[] = $hasAdmins ? '✔ Admin vorhanden. Jetzt install.php vom Webspace löschen und unter admin/ anmelden.' : 'Bitte den ersten Admin anlegen:';
    $ok = !$hasAdmins;
} catch (Throwable $e) {
    $out[] = '✘ ' . ($e instanceof PDOException ? 'Datenbank nicht erreichbar – Zugangsdaten in config.php prüfen.' : $e->getMessage());
}
?><!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>DCN-Scorer Einrichtung</title><link rel="stylesheet" href="style.css"></head><body>
<h1>DCN-Scorer · Einrichtung</h1>
<div class="box"><?php foreach ($out as $l) echo '<p>' . e($l) . '</p>'; ?></div>
<?php if ($ok): ?><form method="post" class="box">
  <p><label>Benutzer<br><input name="username" required></label></p>
  <p><label>Passwort (mind. 10 Zeichen)<br><input name="password" type="password" required></label></p>
  <button class="btn">Admin anlegen</button></form><?php endif; ?>
</body></html>
