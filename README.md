# Dialed In – Brühprotokoll (Prototyp)

Handyoptimierte Web-App, um jede Filterkaffee-Brühung zu dokumentieren und pro Brühung gezielt eine Variable zu verändern. Referenzgerät ist das iPhone 17. Jeder Schritt passt ohne Scrollen in den Bildschirm, die Bedienung klappt mit einer Hand.

Die Oberfläche ist auf Englisch.

## Ablauf
Die Schritte liegen untereinander. Vorwärts geht es über den Hauptknopf unten, zurück per Wischen nach unten am oberen Rand oder über den Pfeil oben.

0. **Start („Dialed in“):** Oben läuft eine kleine Animation, ein handgezeichneter V60, aus dem Kaffee tropft. Darunter liegen die Kacheln: „+“ für eine neue Bohne, daneben die bisherigen Bohnen, zuletzt genutzte zuerst. Bis zu 3 Kacheln stehen zentriert, ab 4 bilden sie ein 3er-Grid. Protokolle gehören immer zu einer Bohne.
1. **Bohnen-Seite:** Ganz oben steht der Name. Darunter folgt eine Zusammenfassung mit Anzahl der Brühungen, Datum und Overall-Score der letzten.
   - „Refine last brew“ startet das Setup, vorbefüllt mit der letzten Brühung.
   - „Show brew diary“ klappt das Tagebuch mit allen Brühungen auf. Langes Drücken auf einen Eintrag kopiert ihn als Text.
   - Über das Mülleimer-Icon löschst du eine Bohne (mit Rückfrage).
2. **Setup:** Unter dem Bohnennamen stehen die Werte als Karte, ein Antippen öffnet ein Bottom Sheet.
   - Brewer, Rezept und Paper wählst du über Kacheln. Paper merkt sich früher genutzte Werte.
   - Dose, Ratio (mit Wassermenge), Grind size und Temperature stellst du mit runden +/−-Steppern ein. Eine neue Brühung startet mit der Temperatur des Rezepts und Grind size 1 Klick.
   - Grind size wahlweise in **Clicks** (1–100) oder als **Number** (0–30 in 0,1er-Schritten). Die Einheit wird mit jeder Brühung gespeichert.
   - Das Rezept füllt die Werte vor und zeigt eine Mahlgrad-Empfehlung.
   - Beim Wiederholen ist jeder geänderte Wert markiert, und unter der Karte steht jede Änderung in einer eigenen Zeile. Bei mehr als einer Änderung kommt der Hinweis „Change only one variable per brew.“
3. **Timer:** Oben stehen die Zeit und die aktuelle Anweisung („Pour … until X g“) mit Fortschrittsbalken, im unteren Drittel die Liste „Steps“.
   - Beim Schrittwechsel ertönt ein weicher Gong, das Handy vibriert und die Anweisung pulsiert kurz.
   - Der letzte Schritt zeigt „Let drain (~Zielzeit)“.
   - Wer vor dem Ablaufen stoppt, wird gefragt, ob wirklich gestoppt werden soll.
4. **Result:** Erfasst werden die Gesamtbrühzeit (vorausgefüllt und editierbar, z. B. „330“ wird zu 3:30), Overall (1–5 in 0,25er-Schritten) sowie Acidity, Sweetness, Bitterness und Body (1–5) per Slider. Ältere Einträge mit Overall auf der 10er-Skala bleiben unverändert und werden als „x/10“ angezeigt. Über „Add notes“ lässt sich optional eine Notiz ergänzen. Beim Wiederholen sind die Werte der letzten Brühung vorbelegt.

## Rezepte
Jedes Rezept ist eine eigene Markdown-Datei in `recipes/`. Die App lädt beim Start alle Dateien, die in `recipes/index.md` stehen. Aktuell gibt es für den V60:
- Tetsu Kasuya 4:6
- James Hoffmann Ultimate V60
- Double Bloom

Wie man ein Rezept anpasst oder neu anlegt (Vorlage: `recipes/_template.md`), steht in [`recipes/README.md`](recipes/README.md). Eine fehlerhafte Rezeptdatei wird übersprungen, und die Startseite nennt Datei und Grund.

## Daten
- Alle Brühungen liegen ausschließlich im `localStorage` des Browsers auf dem Gerät. Es gibt keinen Server, keine Cloud und kein Tracking.
- Browserdaten löschen entfernt auch die Brühungen.
- Export und Import als Datei sind im Code vorhanden, aber vorerst auskommentiert. Damit gibt es im Moment kein Backup und kein Teilen. Zum Reaktivieren die Kommentare in `index.html` und `app.js` entfernen.

## Technik
- Reines HTML + JavaScript (`index.html`, `app.js`), kein Build, keine Abhängigkeiten.
- Läuft statisch, z. B. über GitHub Pages.
- Homescreen-Icon und Favicon: `apple-touch-icon.png`, `favicon.svg`, `favicon-32.png`.

## Lokal starten
`python3 -m http.server` im Ordner ausführen und `http://localhost:8000` öffnen. Direkt als Datei geöffnet kann der Browser die Rezeptdateien nicht laden.
