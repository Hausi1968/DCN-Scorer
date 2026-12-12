<?php
// Gemeinsame Funktionen: Datenbank, Tabellen, Speichern der Ergebnisse.
declare(strict_types=1);

if (basename($_SERVER['SCRIPT_FILENAME'] ?? '') === 'lib.php') { http_response_code(403); exit; }

function dcn_config(): array {
    static $cfg = null;
    if ($cfg === null) {
        $file = getenv('DCN_CONFIG') ?: __DIR__ . '/config.php';
        if (!is_file($file)) throw new RuntimeException('config.php fehlt (Vorlage: config.sample.php).');
        $cfg = require $file;
    }
    return $cfg;
}

function dcn_db(): PDO {
    static $pdo = null;
    if ($pdo === null) {
        $c = dcn_config();
        $pdo = new PDO($c['db_dsn'], $c['db_user'] ?? null, $c['db_pass'] ?? null, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        ]);
    }
    return $pdo;
}

/** Tabellen anlegen (MySQL; SQLite nur für Tests). Mehrfach aufrufbar. */
function dcn_install(PDO $db): void {
    $my = $db->getAttribute(PDO::ATTR_DRIVER_NAME) === 'mysql';
    $auto = $my ? 'INT AUTO_INCREMENT PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
    $tail = $my ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4' : '';
    $text = $my ? 'MEDIUMTEXT' : 'TEXT';
    $db->exec("CREATE TABLE IF NOT EXISTS dcn_matches (
        id VARCHAR(80) NOT NULL PRIMARY KEY,
        kind VARCHAR(10) NOT NULL,
        played_at DATETIME NULL,
        home_club VARCHAR(120) NULL, home_team VARCHAR(40) NULL,
        away_club VARCHAR(120) NULL, away_team VARCHAR(40) NULL,
        points_home INT NOT NULL DEFAULT 0, points_away INT NOT NULL DEFAULT 0,
        legs_home INT NOT NULL DEFAULT 0, legs_away INT NOT NULL DEFAULT 0,
        games_total INT NOT NULL DEFAULT 1,
        finished TINYINT NOT NULL DEFAULT 0,
        result VARCHAR(5) NULL,
        hidden TINYINT NOT NULL DEFAULT 0,
        payload $text NULL,
        received_at DATETIME NOT NULL,
        corrected_by VARCHAR(60) NULL, corrected_at DATETIME NULL
    )$tail");
    $db->exec("CREATE TABLE IF NOT EXISTS dcn_games (
        match_id VARCHAR(80) NOT NULL,
        idx INT NOT NULL,
        label VARCHAR(40) NOT NULL,
        type VARCHAR(10) NOT NULL,
        home_players VARCHAR(255) NOT NULL DEFAULT '', away_players VARCHAR(255) NOT NULL DEFAULT '',
        legs_home INT NOT NULL DEFAULT 0, legs_away INT NOT NULL DEFAULT 0,
        sets_home INT NOT NULL DEFAULT 0, sets_away INT NOT NULL DEFAULT 0,
        winner TINYINT NULL,
        avg_home DECIMAL(6,2) NULL, avg_away DECIMAL(6,2) NULL,
        stats $text NULL,
        corrected TINYINT NOT NULL DEFAULT 0,
        PRIMARY KEY (match_id, idx)
    )$tail");
    $db->exec("CREATE TABLE IF NOT EXISTS dcn_admins (
        id $auto,
        username VARCHAR(60) NOT NULL UNIQUE,
        pw_hash VARCHAR(255) NOT NULL,
        created_at DATETIME NOT NULL
    )$tail");
    $db->exec("CREATE TABLE IF NOT EXISTS dcn_log (
        id $auto,
        at DATETIME NOT NULL,
        who VARCHAR(60) NOT NULL,
        match_id VARCHAR(80) NULL,
        text VARCHAR(500) NOT NULL
    )$tail");
}

function dcn_now(): string { return gmdate('Y-m-d H:i:s'); }

/** ISO-Zeit (UTC) → DATETIME (UTC) */
function dcn_datetime(?string $iso): ?string {
    if (!$iso) return null;
    $t = strtotime($iso);
    return $t === false ? null : gmdate('Y-m-d H:i:s', $t);
}

function dcn_str($v, int $max): ?string {
    if ($v === null) return null;
    if (!is_scalar($v)) return null;
    $s = trim((string)$v);
    return $s === '' ? null : mb_substr($s, 0, $max);
}

function dcn_players($list): string {
    if (!is_array($list)) return '';
    $names = array_values(array_filter(array_map(fn($n) => dcn_str($n, 60), $list)));
    return mb_substr(implode(' / ', $names), 0, 255);
}

/** Prüft die Daten vom Scorer. Liefert Fehlertext oder null. */
function dcn_validate(array $p): ?string {
    if (($p['version'] ?? null) !== 1) return 'Unbekannte Datenversion.';
    if (!is_string($p['id'] ?? null) || !preg_match('/^[A-Za-z0-9._-]{1,80}$/', $p['id'])) return 'Spiel-ID fehlt oder ist ungültig.';
    if (!in_array($p['kind'] ?? null, ['single', 'match'], true)) return 'Art (Einzelspiel/Begegnung) fehlt.';
    if (!is_array($p['games'] ?? null) || count($p['games']) < 1 || count($p['games']) > 50) return 'Keine Spiele in den Daten.';
    foreach ($p['games'] as $g) {
        if (!is_array($g) || !is_int($g['index'] ?? null) || !in_array($g['winner'] ?? null, [0, 1], true)) return 'Spiel unvollständig.';
        if (!is_array($g['home'] ?? null) || !is_array($g['away'] ?? null)) return 'Spiel unvollständig.';
    }
    return null;
}

/**
 * Ergebnis speichern bzw. ersetzen (eine Begegnung kommt nach jedem Spiel neu).
 * Vom Admin korrigierte Spiele werden nicht überschrieben.
 */
function dcn_store_result(PDO $db, array $p): void {
    $db->beginTransaction();
    try {
        $id = $p['id'];
        $exists = $db->prepare('SELECT hidden, corrected_by, corrected_at, home_club, home_team, away_club, away_team FROM dcn_matches WHERE id = ?');
        $exists->execute([$id]);
        $old = $exists->fetch() ?: null;
        $corr = $db->prepare('SELECT idx FROM dcn_games WHERE match_id = ? AND corrected = 1');
        $corr->execute([$id]);
        $keep = array_map('intval', $corr->fetchAll(PDO::FETCH_COLUMN));

        $names = [
            dcn_str($p['home']['club'] ?? null, 120), dcn_str($p['home']['team'] ?? null, 40),
            dcn_str($p['away']['club'] ?? null, 120), dcn_str($p['away']['team'] ?? null, 40),
        ];
        // Vom Admin korrigierte Vereins-/Mannschaftsnamen bleiben erhalten.
        if (!empty($old['corrected_by'])) $names = [$old['home_club'], $old['home_team'], $old['away_club'], $old['away_team']];
        $db->prepare('DELETE FROM dcn_matches WHERE id = ?')->execute([$id]);
        $db->prepare('INSERT INTO dcn_matches (id, kind, played_at, home_club, home_team, away_club, away_team, games_total, finished, result, hidden, payload, received_at, corrected_by, corrected_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')->execute([
            $id, $p['kind'], dcn_datetime($p['playedAt'] ?? null),
            ...$names,
            max(1, (int)($p['gamesTotal'] ?? 1)), !empty($p['finished']) ? 1 : 0, null,
            (int)($old['hidden'] ?? 0), json_encode($p, JSON_UNESCAPED_UNICODE), dcn_now(),
            $old['corrected_by'] ?? null, $old['corrected_at'] ?? null,
        ]);

        $del = $db->prepare('DELETE FROM dcn_games WHERE match_id = ? AND corrected = 0');
        $del->execute([$id]);
        $ins = $db->prepare('INSERT INTO dcn_games (match_id, idx, label, type, home_players, away_players, legs_home, legs_away, sets_home, sets_away, winner, avg_home, avg_away, stats)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
        foreach ($p['games'] as $g) {
            if (in_array($g['index'], $keep, true)) continue;
            $stats = ['home' => $g['home'], 'away' => $g['away'], 'legs' => $g['legs'] ?? [], 'highlights' => $g['highlights'] ?? []];
            $ins->execute([
                $id, $g['index'], dcn_str($g['label'] ?? null, 40) ?? ('Spiel ' . ($g['index'] + 1)),
                ($g['type'] ?? '') === 'double' ? 'double' : 'single',
                dcn_players($g['home']['players'] ?? []), dcn_players($g['away']['players'] ?? []),
                (int)($g['home']['legs'] ?? 0), (int)($g['away']['legs'] ?? 0),
                (int)($g['home']['sets'] ?? 0), (int)($g['away']['sets'] ?? 0),
                $g['winner'], dcn_num($g['home']['average'] ?? null), dcn_num($g['away']['average'] ?? null),
                json_encode($stats, JSON_UNESCAPED_UNICODE),
            ]);
        }
        dcn_recalc($db, $id);
        $db->commit();
    } catch (Throwable $e) {
        $db->rollBack();
        throw $e;
    }
}

function dcn_num($v): ?float { return is_numeric($v) ? round((float)$v, 2) : null; }

/** Punkte, Legs und Ergebnis einer Begegnung aus den Spielen neu berechnen. */
function dcn_recalc(PDO $db, string $id): void {
    $m = $db->prepare('SELECT games_total, finished FROM dcn_matches WHERE id = ?');
    $m->execute([$id]);
    $match = $m->fetch();
    if (!$match) return;
    $q = $db->prepare('SELECT legs_home, legs_away, winner FROM dcn_games WHERE match_id = ?');
    $q->execute([$id]);
    $pts = [0, 0]; $legs = [0, 0]; $n = 0;
    foreach ($q->fetchAll() as $g) {
        $legs[0] += (int)$g['legs_home']; $legs[1] += (int)$g['legs_away'];
        if ($g['winner'] !== null) { $pts[(int)$g['winner']]++; $n++; }
    }
    $finished = $n >= (int)$match['games_total'] ? 1 : 0;
    $result = $finished ? ($pts[0] > $pts[1] ? 'home' : ($pts[1] > $pts[0] ? 'away' : 'draw')) : null;
    $db->prepare('UPDATE dcn_matches SET points_home=?, points_away=?, legs_home=?, legs_away=?, finished=?, result=? WHERE id=?')
        ->execute([$pts[0], $pts[1], $legs[0], $legs[1], $finished, $result, $id]);
}

function dcn_log(PDO $db, string $who, ?string $matchId, string $text): void {
    $db->prepare('INSERT INTO dcn_log (at, who, match_id, text) VALUES (?,?,?,?)')->execute([dcn_now(), $who, $matchId, mb_substr($text, 0, 500)]);
}

function e($s): string { return htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8'); }

/** UTC-DATETIME → deutsche Ortszeit */
function dcn_local(?string $dt, string $fmt = 'd.m.Y H:i'): string {
    if (!$dt) return '';
    $d = new DateTime($dt, new DateTimeZone('UTC'));
    $d->setTimezone(new DateTimeZone('Europe/Berlin'));
    return $d->format($fmt);
}
