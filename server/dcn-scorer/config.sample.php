<?php
// Kopie dieser Datei als config.php speichern und die Werte eintragen.
// config.php NIE in GitHub hochladen (enthält Passwörter).
return [
    // MySQL-Zugang (steht im Kundenbereich des Webhosters)
    'db_dsn'  => 'mysql:host=localhost;dbname=DATENBANKNAME;charset=utf8mb4',
    'db_user' => 'BENUTZER',
    'db_pass' => 'PASSWORT',

    // Schlüssel, den der Scorer mitschickt (Einstellungen → Homepage → Schlüssel).
    // Mindestens 24 Zeichen, z. B. von install.php vorgeschlagen.
    'api_key' => 'HIER-EINEN-LANGEN-ZUFAELLIGEN-SCHLUESSEL-EINTRAGEN',

    // Anzeige: Name des eigenen Vereins (wird hervorgehoben)
    'own_club' => '1.DC Neuwerk 1986 e.V.',
];
