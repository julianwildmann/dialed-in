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
| `time` | Ziel-Gesamtzeit, z. B. `3:30` |
| `description` | Ein Satz zum Rezept |
| `finish` | Optional. Zusatzzeile am letzten Schritt, Standard `Let drain`. Z. B. `Done` (AeroPress) oder `none` für keine Zeile (Espresso). |

## Schritte
Jede Zeile beginnt mit `- ` und hat bis zu vier Teile, getrennt durch `|`:

```
- Zeit | Zielmenge | Handlung | Hinweis (optional)
- 0:45 | 120 g     | Pour      | in circles
- 1:45 | –         | Stir gently once, then swirl
```

- **Zeit:** wann der Schritt beginnt (`m:ss`).
- **Zielmenge:** Gesamtgewicht auf der Waage am Ende des Schritts. `–` heißt: kein Aufguss (z. B. nur Swirl).
- **Handlung:** kurz, ohne Zeitangabe. Mit Zielmenge zeigt die App „Handlung to X g“, z. B. „Pour to 120 g“. Endet die Handlung schon mit „at“ oder „to“ (z. B. „Stop the shot at“), hängt die App nur das Gewicht an. Die Art des Gießens (gently, in circles …) gehört in den Hinweis.
- Die Gramm beziehen sich auf `water`. Ändert man im Setup Kaffeemenge oder Ratio, skalieren die Schritte automatisch mit.
- Der letzte Schritt bekommt in der App automatisch „Let drain (~Zeit)“, außer `finish` sagt etwas anderes.
- Beim Espresso meint `water` das Gewicht des Shots in der Tasse.

Freier Text außerhalb von `## Steps` wird ignoriert und kann für eigene Notizen genutzt werden.
