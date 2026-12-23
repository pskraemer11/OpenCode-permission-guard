# ADR: MCP-Schreiben mit beweisbarem Projektziel als `ask`

**Pfad:** `docs/adr/0008-mcp-schreiben-projektziel-ask.md` **Status:** angenommen am 23.12.2026 (Nutzerentscheid P1-09; Umsetzung `ask`, nie `allow`) **Datum:** 23.12.2026

## Kontext

G-01 (24.11.2026) lehnt jeden MCP-`write`-/`destructive`-Aufruf pauschal mit `deny` ab — innen wie außen. Der Befund vom 23.12.2026 (Sitzung im Repo `tools/lmstudio-log-analysis`): Die aktiven MCP-Erweiterungen `libreoffice-calc` und `xlsx-tools-mcp` schreiben berechtigterweise Zieldateien (etwa `.ods`-Benchmarks) **innerhalb** des Projektordners; diese Aufrufe liefen auf „MCP schreibend verboten (write)“ ohne Zielprüfung und ohne `ask`-Pfad. Die statische Konfiguration kann einzelne Werkzeuge nicht freigeben, ohne MCP-Schreiben allgemein zu öffnen; der Nutzer müsste jede Sitzung Einzelausnahmen quittieren.

## Entscheidung

1. **Zielbezogenes `ask` statt pauschalem `deny`.** Ein `write`-/`destructive`-Aufruf wird `ask`, wenn **alle** Zielfelder absolute lokale Pfade tragen, die physisch innerhalb von Projekt-, Temp- und Vertrauenswurzeln auflösen. Außerhalb, relativ, variabel, physikalisch unlösbar (Junction/Symlink via `physicalPath`) oder fehlende Ziele bleiben `deny`.
2. **Nur absolute Pfade zählen.** Allein Windows-Laufwerkspfade (`/^[A-Za-z]:[\\/]/`) und UNC-Pfade (`\\`) sind beweisbar; `~`, `$VAR`, `%VAR%` und relative Angaben lösen der Guard absichtlich nicht auf — jede dieser Formen bleibt `deny`. Ein reiner Variablenwert, der allein in einem Zielfeld steht, wird allerdings bereits vorher von der unresolved-Regel erfasst und bleibt `ask` (vorbestehendes Verhalten, Review-Re-Check 23.12.2026).
3. **Kein `allow` aus diesem Ast.** Die Freigabe bleibt beim Nutzer; der Ast erteilt nur `deny` oder `ask`. Großenlimits (32000 Zeichen), Notbremse und Geheimnisverdacht laufen unverändert vorher und schlagen das `ask`.
4. **Physische Auflösung wie in der Shell-Prüfung.** Wurzeln und Ziele gehen durch `physicalPath`; die Prüfung findet zur Entscheidungszeit statt (TOCTOU-Grenze gilt unverändert: eine spätere Änderung des Skripts/Ziels wird nicht erneut geprüft).
5. **`mcpOutsidePaths` bleibt Export ohne Stimme.** Die lexikalische Prüfung bleibt für Lesbarkeit und Tests exportiert, nimmt am Urteilspfad aber nicht mehr teil; maßgeblich ist `mcpAbsoluteWriteTargets` (`src/guard.js`).

## Grund und Folgen

Legitime projektinterne Schreibaufrufe werden wieder fragbar statt blockiert, ohne eine generelle MCP-Schreibfreigabe zu öffnen. Das Restrisiko begrenzt sich auf Pfade, die zur Prüfungszeit physisch im Projekt liegen; der Nutzer sieht jeden solchen Aufruf als Rückfrage und nichts wird still freigegeben. Folgen: `tests/mcp-cases.jsonl` wächst auf 54 Fälle (erwartet 11 `allow`, 10 `ask`, 31 `deny`, 2 `model`; Review B1 vom 23.12.2026 ergänzte die Mischfälle, in denen ein nicht absolutes Zielfeld neben beweisbaren den Aufruf `deny` lässt), `tests/test.mjs` prüft die Verzweigung (`mcpP1Checks`), und die Doku (`SECURITY.md` Known Limitations/Open Decisions, `METHODOLOGY*.md`, `README*.md`, `CHANGELOG.md`, `PLANUNG.md`) ist mitgezogen.

## Alternativen

- **Generisches `allow` für bestimmte Werkzeuge** (`libreoffice-calc`, `xlsx-tools-mcp`): verworfen — die Freigabe träte dann auch für Ziele außerhalb des Projekts ein; ein Werkzeugname allein belegt keine Zielgrenze.
- **Relative Pfade projektrelativ auflösen:** verworfen — das Arbeitsverzeichnis des MCP-Servers ist nicht kontrollierbar, die Auflösung wäre mehrdeutig und damit nicht beweisbar.
- **Allowlist ganzer Werkzeugfamilien (Namensmuster):** verworfen — Namen sind heuchel- und umbrechbar; G-01 wurde gerade geschlossen, weil ein MCP-Schreibwerkzeug mehr tun kann als eine Datei anzulegen.
