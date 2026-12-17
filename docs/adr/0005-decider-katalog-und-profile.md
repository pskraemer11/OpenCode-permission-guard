# ADR: JSON-Katalog und Profile für den OpenRouter-Decider

**Pfad:** `docs/adr/0005-decider-katalog-und-profile.md`
**Status:** angenommen am 16.12.2026
**Datum:** 16.12.2026

## Kontext

Die Decider-Kette des Guards war mit vier festen Modell-IDs an festen
Positionen in `src/reviewer.js` verdrahtet; `sanitizeDecisionsConfig` akzeptierte
nur diese vier IDs und deaktivierte bei jeder Abweichung den Remote-Pfad.
Modelle bei OpenRouter wechseln regelmäßig (`:free`-Modelle, Ablaufdaten,
Preise), Benchmarks und Scores ändern sich laufend. Jede Modellpflege war
bisher eine Codeänderung. Gleichzeitig bleiben die Sicherheitsgrenzen aus
ADR 0004 und `SECURITY.md` unverändert: fester Endpunkt, nur redigierte
Struktur, Free vor Paid, Paid nur nach technischer Erschöpfung, Kosten- und
Zeitbudget, fail-closed `ask`.

## Entscheidung

1. `src/decider-catalog.json` (Schema-Version 1) ist die versionierte,
   deployte Datenquelle für Modell-Allowlist und Profilreihenfolge. Sie enthält
   nur Daten: Provider (`openrouter`), exakte versionierte API-Slugs, Stufe
   (`free`/`paid`), Status (`active`/`candidate`/`retired`), Zweck,
   Fähigkeiten (`noul`/`choice`/`score`/`box`), Kontext, Preis-Snapshot und
   optionale Score-Snapshots mit Quelle/Datum. Keine URLs, Schlüssel oder
   Pfade. Aliase (`~…`) und das OpenCode-Präfix `openrouter/` sind verboten.
2. `src/decider-catalog.js` validiert Schema und Profil und liefert die Kette.
   Der Code bleibt die Durchsetzungsschicht: nur Provider `openrouter`, max. 4
   Positionen, max. 2 free vor max. 2 paid, nur aktive Einträge mit
   `shell-decision` und `choice`+`noul`, keine Duplikate, keine unbekannten
   Felder. Jeder Fehler deaktiviert den Remote-Pfad (→ `ask`).
3. `src/shell-reviewer.config.json` wählt nur noch das Profil
   (`decisions.profile: "shell-prod"`); `PERMISSION_GUARD_REVIEWER_DECISIONS_PROFILE`
   kann es überschreiben. Endpunkt, Redaktion, Schwellen, Budgetgrenzen und
   `apiKeyEnv` bleiben unverändert in Code/Konfiguration.
4. Die bisherigen vier Modellfelder (`model`, `fallbackModel`, `paidModel`,
   `paidFallbackModel`) und ihre Env-Varianten bleiben übergangsweise als
   strenger Legacy-Pfad erhalten (exakt dieselbe Validierung wie bisher), damit
   alte Konfigurationen und bestehende Tests weiter fail-closed laufen. Sobald
   ein solches Feld gesetzt ist, gilt der Legacy-Pfad.
5. Benchmark-Scores sind Wartungssignale, kein Laufzeit-Gate. Der Katalog
   enthält nur Snapshots; der Guard-eigene Vergleichstest entscheidet über
   Profilaufnahme. Erste Stufe bleibt ein Provider (OpenRouter); ein zweiter
   Provider (OpenCode-Console `jev-1.13-free` mit eigenem Endpunkt und Key)
   oder ein automatischer lokaler Cross-Backend-Fallback wären ein eigener
   Adapter mit eigener ADR.

## Grund und Folgen

Modellwechsel und Notfall-Fallback werden zu einem JSON-Diff plus Gates,
Benchmark und Deploy; die Sicherheitsgrenzen bleiben im Code verankert.
`src/decider-catalog.js` und `src/decider-catalog.json` werden mitdeployt und
per SHA256 verglichen; `deploy.ps1` hat dadurch einen neuen Inhalt und einen
neuen Pin in `src/guard.js` (erster Deploy danach von Hand). Der Katalog wird
in `setup()`/`loadConfig()` und erneut beim Sanitize jeder Entscheidung geladen;
ein ungültiger Katalog deaktiviert damit sofort fail-closed (→ `ask`), eine
gültige Katalogänderung wirkt an der Laufzeitgrenze ohne Neustart. Scores aus
künftigen Quellen benötigen
eine Lizenzprüfung (insbesondere Artificial Analysis: keine Rohdaten-
Weitergabe, Attribution) und bleiben ohne Einfluss auf das Laufzeitverhalten.

## Alternativen

- Nur Dokumentation ohne Laufzeitwirkung: verworfen, weil Modellpflege dann
  weiterhin Codeänderung bleibt.
- Vollständig freie Modellwahl aus Konfiguration/Env: verworfen, weil Endpunkt-
  und Allowlist-Grenze erhalten bleiben müssen.
- Multi-Provider-Kette in derselben Stufe: zurückgestellt bis zur Machbarkeits-
  probe des OpenCode-Endpunkts und einer eigenen Datenschutz-/ADR-Prüfung.
