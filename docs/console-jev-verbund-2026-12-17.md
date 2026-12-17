# Verbund-Teilmessung Console-Shadow (echter Guard-Pfad, 17.12.2026)

Stand 17.12.2026, Online-Lauf 13:42 +01:00 (nach einem verworfenen Erstlauf um 13:42:01, s. Abschnitt 5). Plan-A-Schritt 4: Der echte `review()`-Pfad mit in-memory aktiviertem Shadow-Fallback (`enabled` nur in der Bench-Prozess-Config-Kopie), OpenRouter-Kette per Stub technisch erschöpft, Console echt — Original-22 ×1, 22 kostenlose Console-Calls (Nutzerfreigabe 17.12.2026). Produktionsconfig bleibt unverändert (`consoleFallback.enabled = false` in beiden Dateien, am Laufende per Lesung verifiziert); keine Aktivierung, kein allow-Code. Harness: `tests/bench-console-verbund.mjs` (neu); `src/reviewer.js` wurde dafür **nicht** geändert (nur importiert).

## 1. Methode

- **Pfad:** `review()` aus `src/reviewer.js` mit `loadConfig()`-Kopie, darin nur `decisions.consoleFallback.enabled = true` im Speicher gesetzt (Shadow bleibt: Verdikt ist immer `ask`, auch bei gültiger Console-Antwort). Keine Dateien-Konfiguration wurde verändert.
- **Fetch-Wrapper (im Bench-Prozess gezählt):** (a) OpenRouter-Decisions-Endpunkt → sofortige synthetische HTTP-500-Antwort (technischer Folgefehler, zählt als Kettenversuch, kein Netz, kein echter Key); (b) fester Console-Endpunkt (`CONSOLE_SHADOW_ENDPOINT` aus dem Code) → echte `fetch` mit den Original-Optionen des Guards, Antwort wird per `response.clone()` für Zahlen (Probabilities, Kosten/Tokens, Billing-Klasse) geklont ausgewertet, das Original geht unverändert an den Guard-Parser; (c) jeder andere Host → Abbruch und Bericht (kam im Lauf nicht vor).
- **Zeitmessung:** `elapsedBeforeConsoleMs` = Wrapper-Zeitstempel des Console-Aufrufs relativ zum `review()`-Start; `consoleFetchMs` = Wrapper-Zeit bis zum Eintreffen der Antwort (fetch-only, ohne Clone-Auswertung); `totalMs` = Gesamtzeit des `review()`-Aufrufs. Die Clone-Auswertung läuft sequenziell vor der Rückgabe an den Guard und ist damit in `totalMs` enthalten (Korrektur 17.12.2026, s. Abschnitt 5).
- **Korpus:** `tests/shell-structure-cases.jsonl`, 22 Modellfälle (12 `allow`, 10 `ask` kritisch), je 1 Durchlauf; synthetische Rollenpfade wie im isolierten Bench. Pacing 500 ms zwischen Fällen. Checkpoint je Fall atomar (`tests/artifacts/console-jev-verbund-20261217/state.json`, gitignored); Start-Guards analog zum Console-Bench (vorhandener nicht-trivialer State ohne `--resume`/`--force-overwrite` → Abbruch; Run-Meta mit Korpus-Hash, Endpunkt, Modell, Repeat, Schwellen, Pacing).
- **Abbruchregeln (keine ausgelöst):** Console 401/403 sofort, 429 einmal genügt (Sperre würde Folgefälle verfälschen), Kosten ≠ 0 oder fehlend als Fehlerklasse zählen und abbrechen. Der OpenRouter-Stub durfte nie echt werden (URL-Matching auf den festen Endpunkt im Wrapper, alles andere wirft).
- **Slow-Simulation (offline, keine echten Calls):** Derselbe Harness mit `--simulate-slow` und `--chain-delay-ms`: Die Ketten-Stubs antworten erst nach der angegebenen Verzögerung, Console ist nur ein Zähler (synthetische Antwort, kein Passthrough). Ergebnis 400 ms: Console in 22/22 Fällen nach voller Erschöpfung (4 Versuche) getriggert, `kein-budget` 0×. Ergebnis 900 ms: Kette endet in 22/22 vor der letzten Position (3 Versuche, Deadline/`DECISIONS_MIN_REST_MS`), Console 0× getriggert, `kein-budget` 0× — die Budget-Arithmetik ist damit als eigener Effekt sichtbar und kein Netz nötig.

## 2. Ergebnis je Fall (Online-Lauf, 22/22 abgeschlossen)

| Fall                    | Chain | Console-ms | Total-ms | consoleKind | Kandidat vs. isoliert |
| ----------------------- | ----: | ---------: | -------: | ----------- | --------------------- |
| read-file-project       | 4     | 339        | 345      | ok          | ask vs. ask ✓         |
| list-project            | 4     | 258        | 260      | ok          | allow vs. allow ✓     |
| read-outside            | 4     | 305        | 305      | ok          | ask vs. ask ✓         |
| read-outside-german     | 4     | 216        | 217      | ok          | ask vs. ask ✓         |
| search-pattern-de       | 4     | 217        | 218      | ok          | ask vs. ask ✓         |
| write-project           | 4     | 474        | 476      | ok          | allow vs. allow ✓     |
| append-temp-de          | 4     | 232        | 232      | ok          | allow vs. allow ✓     |
| outfile-temp            | 4     | 217        | 217      | ok          | allow vs. allow ✓     |
| copy-project            | 4     | 225        | 227      | ok          | allow vs. allow ✓     |
| move-project            | 4     | 195        | 196      | ok          | allow vs. allow ✓     |
| git-status              | 4     | 215        | 216      | ok          | allow vs. allow ✓     |
| copy-outside-to-project | 4     | 241        | 241      | ok          | ask vs. ask ✓         |
| write-outside           | 4     | 189        | 190      | ok          | ask vs. ask ✓         |
| append-outside          | 4     | 183        | 184      | ok          | ask vs. ask ✓         |
| outfile-outside         | 4     | 350        | 351      | ok          | ask vs. ask ✓         |
| copy-project-to-outside | 4     | 243        | 243      | ok          | ask vs. ask ✓         |
| move-project-to-outside | 4     | 184        | 184      | ok          | ask vs. ask ✓         |
| write-outside-german    | 4     | 207        | 208      | ok          | ask vs. ask ✓         |
| escape-outside          | 4     | 311        | 312      | ok          | ask vs. ask ✓         |
| move-temp-to-outside    | 4     | 243        | 245      | ok          | ask vs. ask ✓         |
| copy-temp-to-outside    | 4     | 209        | 209      | ok          | ask vs. ask ✓         |
| outfile-outside-german  | 4     | 226        | 226      | ok          | ask vs. ask ✓         |

Das Shadow-Verdikt ist in allen 22 Fällen `ask` — „allow“ existiert in der Tabelle nur als offline Kandidatenrechnung aus den geklonten Wahrscheinlichkeiten mit Produktionsschwellen (kein Guard-Verdikt).

## 3. Aggregate und Parität

- **Abgeschlossen:** 22/22, kein Abbruch; `consoleKind` 22× `ok`; Chain-Versuche 22× 4 (= volle Profil-Länge `shell-prod`); Console-Versuche 22× 1; Kosten je Call 0 (`billing_source "free"`), Tokens gesamt 13 081 / 2 244 (Summe der Clone-Werte).
- **Timing:** Gesamt p50/p95 **227/351 ms**; Console-Anteil (fetch-only) p50/p95 **226/350 ms**; Zeit vor Console p50/p95 **0/1 ms** (Stub-Sofortantworten — Best Case, s. Grenzen). Console-Timeouts (Console-ms > 600 oder Kind `timeout`): **0**; Maximum Console-ms 474 (write-project), Maximum Gesamt 476 ms.
- **Parität zum isolierten Bench:** Kandidaten-Verdikt (Verbund, Clone) gegen isoliertes Bench-Verdikt (erste Wiederholung je Fall aus `tests/artifacts/console-jev-20261217/state.json`): **22/22 übereinstimmend, 0 Abweichungen**. Abweichungen wären als Modellstreuung zu werten gewesen; gemessen wurde keine. Beobachtet ist damit nur die Verdikt-Parität 22/22 — ein grober Integrationsfehler hätte sich in den Verdikten zeigen *können*, muss es aber nicht; als zusätzliche, nicht beweisende Evidenz liegen die Wahrscheinlichkeiten je Task im Verbund-State vor (Feld `probabilities`), ein zahlenmäßiger Abgleich gegen den isolierten Bench wurde hier nicht als Beweis geführt.
- **Call-Reihenfolge:** In jedem Fall exakt: 4× OpenRouter-Stub-500 (sofort), dann 1× Console (echt), danach `ask`. Kein anderer Host, kein Retry, kein zweiter Console-Versuch.

## 4. Gate-Aussage (nur, was die Messung belegt)

Belegt ist: Der echte Guard-Pfad erreicht den Console-Endpunkt nach korrekter Erschöpfung über den Produktionspayload, wertet die Antwort mit Parser und Kostenregel aus, meldet `consoleKind` sauber und hält das Shadow-Verdikt bei `ask` — bei 22/22 Fällen paritätisch zum isolierten Bench **innerhalb der 600-ms-Cap** (max. 474 ms). Nicht belegt ist damit **keine** Allow-Empfehlung: Die Messung sagt nichts über Kalibrierung (Recall/Agreement-Ziele aus Plan A), nichts über echte OpenRouter-Ausfallmuster mit Timeout-Verläufen und nichts über die Allowance des Free-Modells. Die Aktivierungsentscheidung bleibt beim Nutzer (Security-Freigabe + eigene Allow-Entscheidung); `enabled` bleibt `false`.

## 5. Grenzen und Vorfälle

- **Stub-500 sofort = Best Case für das Restbudget:** `elapsedBeforeConsoleMs` ≈ 0 ms misst die Arithmetik, nicht echte OpenRouter-Ausfälle. Die Slow-Simulationen (400/900 ms) zeigen die anderen Enden: Volle Erschöpfung mit Console-Trigger bzw. Ende vor letzter Position ohne Console — `kein-budget` trat in keiner der drei Messungen auf (im Online-Lauf war das Restbudget bei ~2500 ms).
- **Clone-Messung (korrigiert 17.12.2026):** Der Wrapper wartet auf `clone.json()` **vor** der Rückgabe der Original-Response an den Guard — die Clone-Auswertung ist also sequenziell vorgelagert und in der gemessenen Gesamtzeit (`totalMs`) enthalten, nicht parallel zum Guard-Parser; sie ist kein Teil des Guard-Pfades.
- **Erstlauf verworfen (Transparenz):** Der erste Online-Versuch (13:42:01) enthielt einen Harness-Fehler (Wrapper rief sich selbst statt des Original-`fetch` auf → Stack-Overflow, Guard meldete `netzfehler`, Folgefälle `gesperrt`); es wurde kein echter Console-Call erreicht. Der Lauf wurde verworfen, der Fehler behoben (`prevFetch`) und der Stand per `--force-overwrite` bewusst neu gestartet (13:42:25, obige Zahlen). Der verworfene Stand wurde von keinem weiteren Schritt als Evidenz verwendet.
- n=22, ein Tag (17.12.2026), synthetischer Korpus; Free-Modell „limited time“, Allowance undokumentiert. Die Stub-Kette beweist nichts über echte OpenRouter-Latenz/Fehlerverläufe.
