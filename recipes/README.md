# Rezepte

Jedes Rezept ist eine eigene Datei. Pro Brühmethode gibt es einen Unterordner:

| Ordner | Brewer in der App | Wert für `brewers` |
|---|---|---|
| `v60/` | V60 | `V60` |
| `v60-switch/` | V60 Switch | `V60 Switch` |
| `aeropress/` | AeroPress | `Aeropress` (Anzeige „AeroPress“) |
| `espresso/` | Espresso (Siebträger) | `Espresso` |

Die App lädt beim Start alle Dateien, die in `index.md` stehen. Ein Brewer ohne Rezept ist in der App wählbar, zeigt aber „No recipe yet“.

## Neues Rezept anlegen
1. `_template.md` in den Ordner der Brühmethode kopieren und umbenennen, z. B. `v60/april.md`.
2. Oben (zwischen den `---`) die Werte anpassen.
3. Unter `## Steps` die Schritte eintragen.
4. Den Pfad als neue Zeile in `index.md` ergänzen (`- v60/april.md`).

## Felder oben
| Feld | Bedeutung |
|---|---|
| `id` | Eindeutiger Name, nur Kleinbuchstaben und Bindestriche, am besten mit der Brühmethode vorne (z. B. `aeropress-classic`). **Nicht mehr ändern**, sobald es Brühungen mit dem Rezept gibt (sonst findet das Setup einer bestehenden Bohne das Rezept nicht wieder). |
| `name` | Name in der App |
| `brewers` | Brühgeräte, für die das Rezept gilt, mit Komma getrennt (z. B. `V60, V60 Switch`). Die Schreibweise muss genau dem Wert in der Tabelle oben entsprechen. |
| `dose` | Kaffee in g |
| `ratio` | Verhältnis, z. B. `15` für 1:15 |
| `water` | Wasser in g, auf das sich die Gramm in den Schritten beziehen |
| `temp` | Wassertemperatur des Rezepts in °C (nur zur Info; im Setup starten neue Brühungen immer bei 93 °C) |
| `grind` | Mahlgrad-Empfehlung als Text, z. B. `medium-fine` |
| `time` | Ziel-Gesamtzeit, z. B. `3:30` (steuert den Fortschrittsbalken im letzten Schritt) |
| `description` | Ein Satz zum Rezept |

## Schritte
Die Texte stehen genau so in der Datei, wie sie im Timer erscheinen. Jede Zeile beginnt mit `- ` und hat bis zu drei Teile, getrennt durch `|`:

```
- Zeit | Anweisung (groß im Timer und in der Liste) | Hinweis (optional, klein unter der Anweisung)
- 0:45 | Pour to 120 g | in circles
- 1:45 | Stir gently once, then swirl
- Let drain (~3:30)
```

- **Zeit:** wann der Schritt beginnt (`m:ss`).
- **Anweisung:** steht wörtlich im Timer. Ein Gewicht darin (z. B. `120 g`) ist die Zielmenge, also das Gesamtgewicht auf der Waage am Ende des Schritts. Ohne Gewicht ist es ein Schritt ohne Aufguss (z. B. nur Swirl).
- Das Gewicht bezieht sich auf `water`. Ändert man im Setup Kaffeemenge oder Ratio, rechnet die App nur diese Zahl um; der übrige Text bleibt genau wie in der Datei.
- **Zeile ohne Zeit** (z. B. `- Let drain (~3:30)`): erscheint als zusätzliche Zeile unter dem Schritt darüber, im Timer klein unter der großen Anweisung. So steht auch die Abschlusszeile direkt in den Schritten. Weglassen = keine Zeile.
- Beim Espresso meint `water` das Gewicht des Shots in der Tasse.

Freier Text außerhalb von `## Steps` wird ignoriert und kann für eigene Notizen genutzt werden.
