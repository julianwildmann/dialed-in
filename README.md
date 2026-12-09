# Dialed In – Brühprotokoll (Prototyp)

Handyoptimierte Web-App, um jede Filterkaffee-Brühung zu dokumentieren.

## Ablauf
0. **Start:** neue Bohne oder eine vorherige Bohne. Protokolle gehören immer zu einer Bohne. Die Bohnen-Seite zeigt alle Brühungen dieser Bohne (mit geänderten Variablen), startet „Refine last brew“ mit vorbefülltem Setup und kann eine Bohne löschen.
1. **Setup:** Bean mit optionaler Herkunft, Höhe, Processing, Röstgrad; dann Rezept, Brühmethode (vorerst nur V60; Rezepte sind Brühgeräten zugeordnet: Tetsu Kasuya 4:6, James Hoffmann Ultimate V60, Double bloom), Papier (nur V60/Switch), Bean (Papier: früher genutzte Werte im Dropdown, zuletzt genutzter vorausgewählt), Kaffeemenge, Verhältnis → Wassermenge, Mahlgrad, Wassertemperatur. Das Rezept füllt die Felder vor. Der Name der Brühung entsteht automatisch aus Bohne + Rezept.
2. **Timer:** zeigt die Rezeptschritte mit Zielzeit und Ziel-Wassermenge. Stopp übernimmt die Durchlaufzeit.
3. **Ergebnis:** Durchlaufzeit, Säure/Süße/Bitterkeit/Körper (1–5), Gesamtnote (1–10), Notiz.

## Austausch zwischen Geräten
- **Export:** Auf der Bohnen-Seite „Export this bean as file“. Am Handy öffnet sich das Teilen-Menü (z. B. AirDrop), sonst wird eine JSON-Datei heruntergeladen.
- **Import:** Auf der Startseite „Import brews from file“. Brühungen werden zusammengeführt, bereits vorhandene (gleiche ID) werden übersprungen.

## Technik
Reines HTML + JavaScript, kein Build, keine Abhängigkeiten. Läuft statisch (z. B. GitHub Pages).
Daten liegen ausschließlich im `localStorage` des Browsers auf dem Gerät. Kein Server, keine Cloud, kein Tracking.
Hinweis: Browserdaten löschen entfernt auch die Brühungen. Export kommt später.

## Rezepte
Jedes Rezept ist eine eigene Markdown-Datei in `recipes/`. Wie man ein Rezept anpasst oder neu anlegt, steht in [`recipes/README.md`](recipes/README.md).

## Lokal starten
`python3 -m http.server` im Ordner ausführen und `http://localhost:8000` öffnen. Direkt als Datei geöffnet kann der Browser die Rezeptdateien nicht laden.

Die Oberfläche ist auf Englisch.
