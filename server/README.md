# Homepage-Teil: Ergebnisse empfangen und anzeigen

Der Ordner `dcn-scorer/` kommt auf den Webspace (PHP 8.x + MySQL). Er enthält:

| Datei | Zweck |
| --- | --- |
| `api/ergebnis.php` | Empfänger: Der Scorer schickt hierher nach jedem beendeten Spiel das Ergebnis |
| `anzeige.php` | Ergebnisliste und Einzelansicht zum Einbinden in Joomla (`?format=json` liefert die Daten für andere Programme, z. B. später die Vereins-App) |
| `admin/` | Verwaltung: Admins melden sich an, korrigieren Ergebnisse, blenden aus, löschen, legen weitere Admins an |
| `install.php` | Einmalige Einrichtung (Tabellen + erster Admin), danach löschen |
| `config.sample.php` | Vorlage für `config.php` (Datenbank-Zugang, Schlüssel) |

## Einrichten (einmalig)

1. Im Kundenbereich des Webhosters eine MySQL-Datenbank anlegen (oder eine vorhandene nutzen; alle Tabellen beginnen mit `dcn_`).
2. `config.sample.php` kopieren, als `config.php` speichern und Datenbank-Zugang eintragen.
3. Den Ordner `dcn-scorer/` per FTP in das Hauptverzeichnis der Homepage hochladen (neben Joomla, z. B. `https://www.dc-neuwerk.de/dcn-scorer/`).
4. `https://www.dc-neuwerk.de/dcn-scorer/install.php` aufrufen. Die Seite zeigt einen Schlüssel-Vorschlag: in `config.php` bei `api_key` eintragen, neu hochladen. Dann den ersten Admin anlegen.
5. `install.php` vom Webspace löschen.
6. Im Scorer: Einstellungen → Homepage → Haken setzen, Empfänger-Adresse `https://www.dc-neuwerk.de/dcn-scorer/api/ergebnis.php` und den Schlüssel eintragen → „Verbindung testen“ → Speichern.

## In Joomla anzeigen

Ein Modul „Eigener Inhalt“ (Custom HTML) oder einen Beitrag anlegen und einfügen:

```html
<iframe src="/dcn-scorer/anzeige.php?anzahl=10" style="width:100%;height:600px;border:0" title="Ergebnisse"></iframe>
```

Nur eine Mannschaft: `anzeige.php?mannschaft=C2`.

## Wie die Übertragung abläuft

- Nach jedem beendeten Spiel schickt der Scorer den Stand der ganzen Begegnung (nur beendete Spiele). Die Homepage ersetzt den alten Stand.
- Ohne Internet bleibt das Ergebnis in einer Warteschlange auf dem Scorer-Rechner und wird jede Minute bzw. beim nächsten Start erneut geschickt.
- Korrekturen eines Admins bleiben erhalten, auch wenn der Scorer danach noch einmal schickt. Jede Korrektur steht im Protokoll (Admin → Admins).
- Der Zugang ist durch den Schlüssel geschützt; ohne passenden Schlüssel nimmt die Homepage nichts an.
