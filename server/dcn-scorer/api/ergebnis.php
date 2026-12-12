<?php
// Empfänger: Der DCN-Scorer schickt hierher nach jedem beendeten Spiel das Ergebnis (JSON).
declare(strict_types=1);
require __DIR__ . '/../lib.php';

header('Content-Type: application/json; charset=utf-8');
function reply(int $code, array $body): never {
    http_response_code($code);
    echo json_encode($body, JSON_UNESCAPED_UNICODE);
    exit;
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') reply(405, ['ok' => false, 'error' => 'Nur POST erlaubt.']);
try {
    $cfg = dcn_config();
} catch (Throwable $e) {
    reply(500, ['ok' => false, 'error' => 'Empfänger nicht eingerichtet (config.php fehlt).']);
}
$key = $_SERVER['HTTP_X_DCN_KEY'] ?? '';
if (strlen($cfg['api_key'] ?? '') < 24 || !hash_equals($cfg['api_key'], $key)) reply(401, ['ok' => false, 'error' => 'Schlüssel falsch.']);

$raw = file_get_contents(getenv('DCN_INPUT') ?: 'php://input', false, null, 0, 2_000_000);
$p = json_decode($raw ?: '', true);
if (!is_array($p)) reply(400, ['ok' => false, 'error' => 'Keine gültigen Daten.']);
if (!empty($p['test'])) {
    try { dcn_db(); } catch (Throwable $e) { reply(500, ['ok' => false, 'error' => 'Datenbank nicht erreichbar.']); }
    reply(200, ['ok' => true, 'message' => 'Verbindung zur Homepage in Ordnung.']);
}
if ($err = dcn_validate($p)) reply(422, ['ok' => false, 'error' => $err]);

try {
    $db = dcn_db();
    dcn_install($db);
    dcn_store_result($db, $p);
} catch (Throwable $e) {
    error_log('DCN-Scorer: ' . $e->getMessage());
    reply(500, ['ok' => false, 'error' => 'Speichern auf der Homepage fehlgeschlagen.']);
}
reply(200, ['ok' => true, 'id' => $p['id']]);
