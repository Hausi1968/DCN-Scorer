# DCN-Scorer

Dart-Scorer des 1.DC Neuwerk 1986 e.V. für Vereins- und Ligaspiele. Läuft als Desktop-Programm (Electron) auf Windows und Linux, auch ohne Internet.

- Konzept: https://claude.ai/artifact/WfdKFCg3NnEKswEHSM25Rj
- Benutzerhandbuch: https://claude.ai/artifact/8hMExHm28wu2w9cj7M9oKF

## Stand

- X01 (301/501/701), Double-Out, optional Double-In, Best of X Legs und Sets
- Anwurf per Ausbullen, danach automatischer Wechsel pro Leg
- Eingabe als Summe pro Aufnahme, per Touch-Tasten oder Ziffernblock
- Bust-Erkennung, Abfrage der Dart-Anzahl beim Checkout und der Darts aufs Doppel
- Rückgängig und Korrektur früherer Aufnahmen
- Statistik: 3-Dart-Average, First-9-Average, 180er, 140+, 100+, höchstes Finish, Short Legs, Doppelquote
- Checkout-Vorschläge ab 170 Rest
- Mannschaftsbegegnung nach DKV-Vorlage (4 Einzel, 2 Doppel, 4 Einzel, Best of 5, 1 Punkt pro Spiel, Legs summiert)
- Anwurf nachträglich per Pfeil-Taste tauschen
- Stromausfallsicheres Speichern nach jeder Aufnahme (Datei im Benutzerordner, Sicherungskopie, Archiv pro Spiel)
- Optionales Zuschauerfenster für 2. Bildschirm oder Beamer
- Einstellbar, welche Werte am Board und im Zuschauerfenster erscheinen

- Übertragung an die Homepage nach jedem beendeten Spiel, mit Warteschlange ohne Internet (PHP-Empfänger, MySQL, Joomla-Anzeige, Admin-Korrekturen; siehe `server/README.md`)

Noch offen: Abgleich der Spieler- und Vereinsliste mit der Homepage.

## Entwickeln

```bash
npm install
npm start      # Programm starten
npm test       # Tests der Spiellogik
npm run dist   # Installer für Windows (.exe) und Linux (.AppImage) bauen
```

## Aufbau

| Ordner | Inhalt |
| --- | --- |
| `src/core/` | Spiellogik ohne Oberfläche: X01, Checkout-Wege, Statistik, Mannschaftsbegegnung |
| `src/renderer/` | Oberfläche (Eingabe, Anzeige, Einstellungen, Zuschauerfenster) |
| `src/main/` | Electron-Hauptprozess und Fenster |
| `assets/` | Vereinslogo und Überschrift als Grafik |
| `server/` | Homepage-Teil (PHP + MySQL): Empfänger, Anzeige, Verwaltung |
| `test/` | Tests (`node --test`) |

Die Schrift Monotype Corsiva wird nicht mitgeliefert; die Überschrift liegt als Grafik in `assets/title.png`.
