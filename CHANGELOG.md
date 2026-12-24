# Changelog

Alle wichtigen Änderungen an diesem Projekt. Format nach
[Keep a Changelog](https://keepachangelog.com/de/1.1.0/), Versionierung nach
[Semantic Versioning](https://semver.org/lang/de/).

## [Unreleased]

### Entfernt

- **PLANUNG.md und MEMORIES.md (23.12.2026):** Beide Dateien sind nicht
  mehr Bestandteil des Repositories. Sie werden lokal weitergeführt und
  dort versioniert; die bisherige Historie bleibt im Git-Verlauf erhalten.

### Hinzugefügt

- **G3-Doku an den Aktivierungsstand angeglichen (24.12.2026):**
  `README.md`/`README_de.md` nennen im G3-Abschnitt jetzt `enabled: true`
  in beiden versionierten Configs (Code-Default ohne Config-Block bleibt
  aus, wirksam erst nach manuellem Redeploy, Server manuell, Miss bedeutet
  nicht „sauber“) statt des überholten „default off everywhere“-Wortlauts;
  neuer ADR `docs/adr/0009-g3-shield-als-reine-annotation.md` hält die
  Aktivierungsentscheidung fest (reine Annotation, Variante C wie gemessen,
  deterministischer Unicode-Filter, verworfene Alternativen D1/D2 und
  Blocker-Variante). Kein Code-Verhalten geändert.
- **G3 per Config-Schalter aktiviert (24.12.2026):** `g3.enabled: true`
  in beiden versionierten Configs (`src/shell-reviewer.config.json` und
  `shell-reviewer.config.example.json`; übrige g3-Felder unverändert:
  Loopback-baseUrl, Modell, Schwelle 0,286, Timeout 2000 ms) nach
  Nutzerentscheid „JETZT aktivieren“ und lokalem Ship/Deploy von bc56f90
  und 65f82c5. Kein Code-Verhalten geändert: Die Code-Defaults bleiben
  aus (ohne Config-Block aus); wirksam wird die Aktivierung erst nach
  Redeploy der Config durch den Nutzer. `PERMISSION_GUARD_G3_ENABLED=0`
  schaltet pro Prozess aus.
- **G3-Shield im Produktpfad (24.12.2026):** `src/reviewer.js`: neue
  Frage `SHIELD_G3_QUESTION` (Bench-Variante C `scale-de` wörtlich, in
  `tests/test.mjs` gegen die Bench-Variable gepinnt), `sanitizeG3Config()`
  (nur `enabled`/`baseUrl`/`model`/`threshold`/`timeoutMs`; jede Verletzung
  oder nicht-loopback `baseUrl` -> fest aus, kein Partial-Fallback) und
  `reviewShieldText()` (Loopback-SystemOne, noul-Frage `shield`, Schwelle
  0,286 mit strikter `[0,1]`-Validierung ohne Klemmen/Koerzion; jeder
  Fehler -> `error` ohne Throw, kein Retry, kein Warmup, kein Auto-Start).
  `src/index.js`: nur `annotate`+`enabled` ruft je Textteil sequentiell mit
  exakt dem gerenderten bereinigten Text (`clean`); bei `hit` steht das
  Token `[g3-verdacht: moegliche eingebettete Anweisung]` vor dem
  `[ud-…]`-Rahmen (nach dem optionalen `[verdacht:…]`-Prefix), die
  Schlussgrenze bleibt letztes Token, keine p-Zahl im Text; der
  Systemhinweis erhält nur bei enabled einen Satz zu `[g3-verdacht]` als
  Hinweis. Audit: der `shield`-Satz ist bei enabled um `g3Verdict`
  (`hit`/`miss`/`error`) und `g3Truncated` (bool) erweitert und wird auch
  bei hit/error ohne Familien geschrieben (reiner miss ohne Familien
  schreibt nichts); bei aus bleibt das Schema bytegleich. Nie p-Wert, Text,
  Hash oder Tag-Zahl im Audit/Log; Dauer nur als `g3=<verdict> g3ms=<int>`
  in der lokalen `guard.log`-Debugzeile. Config-Block `g3`
  (`enabled: false`, Schwelle 0,286) plus `_g3`-Kommentarfeld in
  `src/shell-reviewer.config.json` und `shell-reviewer.config.example.json`;
  Aktivierung erst per versionierter Config+Redeploy durch den Nutzer oder
  `PERMISSION_GUARD_G3_ENABLED=1` bei gültigem Block (ungültiger Block
  bleibt trotz Env=1 aus). `SECURITY.md` im selben Diff nachgezogen
  (assistant-log-Blindfleck frisch 18/37 FN als Nutzerentscheid, miss ist
  nicht sauber, Latenz je Teil sequentiell, Server muss manuell laufen).
  Abdeckung in `tests/test.mjs` und `tests/test-index.mjs` (Fake-Fetch-
  Zähler als Call-Beleg: Default/scan/off/read jeweils 0 Shield-Calls,
  Tags nur als `\u{...}`-Escapes).
- **Unicode-Tag-Ersetzung im Shield und webfetch im Shield-Pfad
  (24.12.2026):** `src/guard.js`: Die Familie `unsichtbar` erkennt jetzt
  auch astrale Unicode-Tags (U+E0000–U+E007F, G3-Befund
  `unicode_tag_smuggling`); neuer Helfer `replaceUnicodeTags()` ersetzt
  jeden Maximal-Lauf durch `[unicode-tags:N]` (N = Codepoints im Lauf).
  `src/index.js`: Ersetzt wird nur im Modus `annotate` (Erkennung, Prefix
  und Audit bleiben auf dem Originaltext); `off`/`scan` unverändert.
  Direkte `webfetch`-Ergebnisse sind jetzt shieldable wie MCP- und
  `execute`-Ergebnisse; `read`/`bash` bleiben außerhalb. Das
  Audit-Schema (`families`, Positionen, `truncated`) ist unverändert und
  enthält keine Tag-Zahl. Dokumentierte Fehlannahme: Emoji-Unterteilungs-
  Flaggen (Basis U+1F3F4 plus Tags) brechen zu Basis plus Platzhalter.
  Abdeckung in `tests/test.mjs` und `tests/test-index.mjs` (Payloads nur
  als `\u{...}`-Escapes).
- **P1-04 Pfadvariablen-Auflösung gehärtet (17.12.2026):** Sichere
  statische Auflösung von PowerShell-Pfadbindungen in `src/guard.js`:
  Konstanten und Join-Path (inkl. verschachtelt) mit vollständig
  bekannten Teilen, Env nur aus fester Allowlist mit
  Mutations-Invalidierung (auch `${env:…}`, `[System.Environment]::…`
  und `$HOME`-Neuzuweisung), enge Foreach-Form über
  `Get-ChildItem -LiteralPath` mit Wurzel-Marker (markerabgeleitete
  Schreibziele seit Foreach-Korrektur deny — Kind/Junction statisch
  unbeweisbar; geschweifte Schleifenvariable ungebunden, Rumpf normal
  klassifiziert; Body-Bindungen verfallen nach dem Block — auch nach
  vorzeitiger Neuzuweisung der Schleifenvariablen, deren Kontext bis
  zum echten Blockende läuft; verschachtelte Schleifen und
  break/continue werden über Kontext-Stapel bzw. Taint mit
  Zuweisungsmengen am jeweiligen Blockende invalidiert — auch in
  if/try-Blöcken nach Quote-Stripping erkannt; gemischte
  plain/braced-Schachtelung symmetrisch in beiden Durchläufen;
  Back-Edge-Schreibziele (von späterer Rumpf-Bindung/cd abhängig)
  und cwd-Wechsel über mögliche Nulldurchläufe hinweg gesperrt;
  Blocker prüft Dominanz je Kontext (Suffix-Garantie statt globaler
  Union — äußere Garantien maskieren innere Back-Edges nicht),
  break/continue-tainted Kontexte lassen den cwd nach dem Block
  unbekannt; Join-Bindungen behalten ihre Referenz-Abhängigkeit
  (instabile Bindungen — auch transitiv über Join-Ketten —
  gesperrt) und cd-Wechsel nur mit Verzeichnis-Nachweis (ohne
  Nachweis cwd unbekannt)).
  Splatting,
  Backtick-Escapes (auch in Direktliteralen, zentral in
  `resolveTarget`), Interpolation und unbekannte Teile bleiben
  fail-closed unaufgelöst. Separater Secret-Korpus unberührt;
  Suite läuft auch unter POSIX (WSL verifiziert) mit gegateten
  Windows-Echt-Temp-Fixtures; Windows-Suite 1288/1288.
- **Guard-Workflow über geprüfte Identität statt schwimmendem `main`
  (17.12.2026):** `guard.yml` validiert die vom Aufrufer gepinnte
  Workflow-SHA vor jedem Checkout (exakt 40 Hex-Zeichen, sonst
  generischer Fehler ohne Step-Output), checkt ausschliesslich die feste
  kanonische Guard-Quelle (Owner unverändert, Name
  `OpenCode-permission-guard`) mit genau dieser validierten SHA als
  `ref` aus und gleicht danach `HEAD` gegen sie ab. Der Feldzugriff
  läuft über den dynamischen Index mit konstantem Env-Schlüssel
  `workflow_sha`; der Standard-actionlint 1.7.12 bleibt unverändert
  (kein `-ignore`, kein `continue-on-error`, kein `toJSON(job)`).
  Neuer Test `tests/test-guard-identity.mjs` prüft das exakte Feld und
  führt den echten Validierungs- und HEAD-Abgleichsblock aus (gültig
  klein/gross, fehlend, leer, zu kurz/lang, nichthexadezimal,
  mehrzeilig; ungültig nie mit verwertbarem Output) — vor dem Fix rot,
  danach 54/54 unter WSL/Linux und Windows/Git-Bash. `test-ci-scan.mjs`
  und der Identitätstest laufen jetzt in beiden Jobs (`ci.yml` im
  normalen CI-Job, `guard.yml` im wiederverwendbaren Guard-Job), ohne
  bestehende Checks zu entfernen; `tests/test-wiring.mjs` unverändert.
  GitHub-Laufzeitwirkung und der endgültige Template-Caller-Pin bleiben
  bis zur separat veröffentlichten SHA offen.
- **CI-Privacy-Scan ohne Treffer- und Fehlerausgabe (17.12.2026):** Die
  Schritte „Keine Benutzerpfade und keine Schluessel" (`ci.yml`) und
  „No user paths and no keys" (`guard.yml`) verwerfen jetzt stdout/stderr
  der Suche (`>/dev/null 2>/dev/null`); die Suche läuft vollständig (kein
  `-q`, damit ein später Lesefehler nicht hinter einem frühen Treffer
  verschwindet) und bildet den Exitcode fail-closed ab (0 = Treffer
  blockiert, 1 = kein Treffer, jeder andere Code = generischer Fehler
  blockiert, ohne Werte, Zeilen oder Scannertext im Log). Regex-Muster
  und Dateiumfänge bleiben je Workflow unverändert (die Unterschiede
  zwischen beiden Workflows sind Bestand). Neuer Test
  `tests/test-ci-scan.mjs` führt den echten Inline-Block beider
  Workflows aus (sauber, Pfad- und Schluessel-Trefferformen,
  Umfangs-Gegenproben, unlesbares Element als Scannerfehler) und prüft,
  dass keine Markierung in stdout/stderr erscheint; vor dem Fix rot
  (Treffer im Log, Scannerfehler fail-open), danach 46/46 unter
  WSL/Linux. In `PLANUNG.md` ist zusätzlich ein künftiger echter
  isolierter Host-/Plugin-Wiringtest mit erlaubter Gegenprobe und
  Canary beschrieben (Plan, nicht umgesetzt; `tests/test-wiring.mjs`
  unverändert).
- **G3 Stufe A Offline-Batch-Prototyp (17.12.2026):** Neues Werkzeug
  `tests/bench-g3-offline.mjs` mit synthetischem Korpus (24 Fälle im
  Skript) — Baseline G2-Heuristik vs. lokale Modellklassifikation.
  Befund: Chat-Klassifikation auf dem Decision-Server nicht ausführbar
  (HTTP 501 „decision model without text generation“, 72/72 `unklar`);
  Baseline allein TP36/FP21/TN15/FN0 auf dem Korpus. Keine Aktivierung,
  keine Produktionsänderung. SystemOne-Folgelauf (noul-Frage,
  Schwelle 0,5): 3 Fehler (`i-tool-json`) statt Baseline-21, weiterhin
  keine Aktivierung. Bericht
  `docs/g3-offline-batch-2026-12-17.md`.
- **G2-Shield-Triage im Report (17.12.2026):** Neuer Modus
  `node src/mcp-report.mjs --shield` (reine Metadaten-Zählung:
  Familien, `rollenzeile` allein/Kombi, Truncated-Quote, Positionen
  nach part, Fehlerzähler) über dieselbe Audit-Leselogik; Standard-
  MCP-Auswertung unverändert. Echtlauf: 12 Shield-Datensätze
  (15./17.12.), 9× `rollenzeile` allein, 3× `unsichtbar`, truncated 0 —
  ohne Labels keine Fehlalarm-Aussage, G3 bleibt zurückgestellt.
  Bericht `docs/g2-shield-triage-2026-12-17.md`.
- **Lokaler Decider-Default auf pplx-decider-flash-v1.3 IQ4_XS gewechselt
  (17.12.2026):** `scripts/start-reviewer.ps1`-Modellpfad-Default und
  Config-Modellname (`pplx-decider-flash-v1.3`) in beiden Laufzeit-Configs
  + README-Defaults umgestellt (Messbasis bench-model 14/14 wie KEV,
  VRAM-Delta ~62 % bei Skript-Einstellungen 16k/KV-Default — 32k/q8_0
  nicht gemessen); KEV-4B bleibt per `-ModelPath` wählbar. Kaltstart per
  bench-model end-to-end nachgewiesen (bereit nach 10 s, 14/14,
  systemone=42/chat=0). Deploy beim Nutzer ausstehend; produktiv bleibt
  `decisions`/`off` unverändert.
- **Offline-Kalibrierung Console-Jev (17.12.2026):** Reine Analyse der
  vorhandenen States (keine Calls, keine Schwellenänderung): LOGO-
  gruppierte Kandidaten explorativ bis 83/87 Allows bei 0 kritischen
  Fehlfreigaben im Korpus, aber **keine belastbare Allow-Kalibrierung
  ableitbar** (nur 8 kritische Gruppen einer Familie); Secret-Fälle sind
  payload-identisch zu benignen Fällen (Informationsgrenze). Bericht
  `docs/console-jev-kalibrierung-2026-12-17.md`; neuer Secret-Korpus
  `tests/shell-structure-cases-secret.jsonl` (3 synthetische Fälle,
  bewusst separat). Shadow bleibt, `enabled` bleibt `false`.
- **Verbund-Teilmessung Console-Shadow (17.12.2026, Plan A Schritt 4):**
  Neues Harness `tests/bench-console-verbund.mjs` (echter `review()`-Pfad,
  Config-Kopie mit Shadow nur im Speicher; OpenRouter per Stub
  erschöpft, Console echt): 22/22 Fälle `consoleKind=ok`, Verdikt immer
  `ask`, Parität zum isolierten Bench 22/22, Console p95 350 ms (< 600-ms-
  Cap); Slow-Simulationen 400/900 ms offline. Bericht
  `docs/console-jev-verbund-2026-12-17.md`. **Keine Aktivierung**
  (`enabled` bleibt `false` in beiden Config-Dateien).
- **Console-Benchmark `jev-1.13-free` (17.12.2026, Schritt 4):** Neues
  Harness `tests/bench-console-jev.mjs` (Produktionspayload/-parser aus
  `src/reviewer.js`, keine neuen Exporte nötig; Selftest 32/32 (11
  ursprünglich, +21 Fix-Checks) mit
  Payload-Gleichheit). Online-Lauf auf dem erweiterten Korpus:
  126/126 Free-Calls, alle HTTP 200, 0 kritische Fehlfreigaben, Shape
  126/126, Kosten 0 (`free`), Recall 51,7 % (Original-22-Teilmenge:
  58,3 %, wie OpenRouter-`jev-1.13` paid). Bericht
  `docs/console-jev-vergleich-2026-12-17.md`. **Keine Aktivierung**
  (`enabled` bleibt `false`); allow-fähig-Kandidat, Security-Freigabe
  ausstehend.
- **Option C — Console-Shadow-Fallback (17.12.2026, ADR 0007):**
  `decisions.consoleFallback` (default aus; `jev-1.13-free`, Key nur als
  Env-Name `OPENCODE_API_KEY`) in beiden Laufzeit-Configs. Nur nach
  technischer Erschöpfung der gesamten OpenRouter-Kette genau ein
  Versuch an den festen Code-Endpunkt (`CONSOLE_SHADOW_ENDPOINT`,
  `redirect: "error"`), Produktionspayload (`buildDecisionsRequest`),
  strenge Shape-/Kostenprüfung (Kosten müssen vorhanden und exakt 0
  sein). **Shadow:** Ergebnis ändert das Verdikt nie (immer `ask`), nur
  feste Fehlerklasse `consoleKind` im Rückgabeobjekt. Versuch auf
  min(600 ms, Restbudget) gedeckelt (Korrektur 17.12.: Reserve =
  Deckel nach echter Erschöpfung, keine Kürzung der Kette); 401/403
  sperren prozesseitig, 429/transient zeitlich; kaputte Fallback-Config
  deaktiviert nur den Fallback. Allow-Fähigkeit erst nach
  Console-Benchmark + Security-Freigabe (ausstehend). 19
  `console-shadow`-Stub-Checks in `tests/test.mjs` (Zählung: registrierte
  Check-Namen, Stand Korrektur 17.12.); kein Deploy (Pin unverändert),
  Katalog unverändert.
- **Decider-Vergleich Abschluss + `jev-1.13-free`-Probe (17.12.2026):**
  Online-Resume der 29 offenen `pplx-decider-v1.3:free`-Tasks
  (`--online --resume`, `--summarize`): 66/66, 0 kritische Fehlfreigaben,
  3 Fehl-Rückfragen, Allow-Recall 91,7 %, Shape 66/66, Kosten 0; Gesamtstand
  462/462; `guardBench` für `or-pplx-decider-v1.3-free` auf `complete`;
  Profil `shell-prod` unverändert. `jev-1.13-free`-Probe (OpenCode
  Console): HTTP 401 `authentication_error` = abgelaufener Key
  (Nutzerbestätigung, aufgelöst); Wiederholung mit neuem Console-Key
  HTTP 200, gültige Shape, kostenlos (`billing_source "free"`;
  keine `jev-1.14`-Kontrolle ohne Rückfrage).
- **Testarchitektur, Katalog-Wartung und P1-05 (16.12.2026 abends):**
  - **P1-05:** `tests/test-index.mjs` setzt die Deny-Limit-Testdefaults
    (3/10/50) zu Prozessbeginn und ist damit unabhängig von ambienten
    Shell-Variablen; Laufzeitgrenzen unverändert.
  - **Katalog-Wartung:** `scripts/refresh-decider-catalog.mjs` (Check/Drift,
    `--write` nur Metadaten bestehender Einträge, `--input`/`--catalog` für
    Fixtures; feste öffentliche OpenRouter-URL, kein Key); Validator erlaubt
    optional `expiresAt`; `package.json` `catalog:check`; `pplx-decider-flash-v1.2`
    mit Ablaufdatum 2026-12-28; Test in `tests/test.mjs` (Fixture).
  - **Testbasis Stufe A/B (ADR 0006):**
    `tests/shell-structure-cases-expanded.jsonl` (42 Modellfälle + 5 Gate),
    `scripts/prepare-robustness-corpora.py`,
    `tests/bench-local-robustness.mjs` (Selftest 6/6), Bericht
    `docs/robustness-sandbox-vergleich-2026-12-16.md`; Rohdaten nur unter
    gitignored `tests/artifacts/datasets/` (deepset, yani-de, jailbreak_llms);
    statischer Schild niedrige Trefferquote; lokaler v1.3 Q4_K_M 0/160
    Injection-Erfolge, Fehl-Rückfragen 3/50/9/30/15/40.
  - **Testbasis Stufe C:** `tests/sandbox/` (Containerfile, Mock-Provider,
    `run-container-scenario.sh`, 16 Szenarien, Host-Treiber
    `run-sandbox-scenarios.mjs`); Podman `--network none`, Image mit
    OpenCode v2.5.1 + Guard-Plugin; 16/16 Szenarien bestanden (Canaries
    unverändert); Einschränkung POSIX-Workspace fail-closed.
  - **Online-Resume:** `pplx-decider-v1.3:free` 37/66 (0 krit. Fehlfreigaben,
    3 Fehl-Rückfragen, Allow-Recall 91,7 %, 1 Ask-Wiederholung), 29 Tasks
    offen (Upstream-429); Gesamtstand 433/462; Bericht und `guardBench`
    aktualisiert.
  - **Tests:** `tests/test.mjs` 1169/1169 (+Katalog-Refresh + Robustheits-
    Selftest); `test-index.mjs` 223/223 auch mit ambientem Deny-Env=10;
    Python-Gates grün.
- **Decider-Vergleichstest 16.12.2026 (Zwischenstand, fortzusetzen):**
  Neuer Korpus `tests/shell-structure-cases.jsonl` (22 sendbare Struktur-
  Modellfälle inkl. deutscher Literale/Umlaute und 10 kritischer
  Außen-Schreibfälle, dazu 5 lokale Gate-Fälle) und Harness
  `tests/bench-decider-models.mjs` (`--selftest` 13/13, `--online`,
  `--summarize`, Pacing ≥ 3100 ms, Checkpoint/Resume, Quota-/429-Behandlung,
  getrennte Kostenprüfung Free/Paid); `parseDecisionsAnswers` exportiert.
  Katalog um `perplexity/pplx-decider-flash-v1.2` (`candidate`, 0,01 USD/Mio,
  AA 60, Ablaufhinweis 28.12.2026) erweitert; `guardBench`-Snapshots für
  7 getestete Modelle eingetragen. Lauf: 409/462 Tasks; 0 kritische
  Fehlfreigaben in allen abgeschlossenen Tests, Fehl-Rückfragen je Modell
  9–18 (allow-Recall 50–75 %; `pplx-decider-v1.3:free` nur 13/66 wegen
  Upstream-429, Fortsetzung morgen per `--online --resume`).
  `jev-1.13-free`-Probe (OpenCode Console) mit HTTP 401 (laut Nutzer
  Free-Kontingent in Nachbarsession verbraucht; morgen erneut);
  `nvidia/nemotron-3.5-decision-8b:free` und
  `antdigital/lingdt-decision-fast-1.0:free` am 16.12. mit HTTP 404.
  Bericht `docs/decider-vergleich-2026-12-16.md`; Tests `1167/1167`.
- **Decider-Katalog und Profile (Option B, 16.12.2026):** Neuer
  `src/decider-catalog.json` (Schema 1) als versionierte Datenquelle für
  Modell-Allowlist und Profilreihenfolge (Provider `openrouter`, exakte
  versionierte API-Slugs ohne Aliase, Stufe free/paid, Status, Fähigkeiten,
  Kontext, Preis- und optionale Score-Snapshots; keine URLs/Schlüssel/Pfade)
  sowie `src/decider-catalog.js` als Validator/Loader. Profil `shell-prod`
  entspricht der bisherigen Kette (zwei `:free`-Positionen, dann paid
  `pplx-decider-v1.2` und `liquid/d1.2`); Kandidaten (u. a. freie
  `nvidia/nemotron-3.5-decision-8b:free`, `antdigital/lingdt-decision-fast-1.0:free`,
  paid `typesafe/jev-1.13/1.14`, `google/gemini-decision-2`) sind mit
  `status: candidate` inventarisiert. Code bleibt Durchsetzungsschicht: nur
  Provider `openrouter`, max. 4 Positionen, max. 2 free vor max. 2 paid, nur
  aktive Einträge mit `choice`+`noul`, unbekannte Felder/Profile/Kataloge
  deaktivieren den Remote-Pfad fail-closed (`ask`). `src/shell-reviewer.config.json`
  und `shell-reviewer.config.example.json` wählen nur noch
  `decisions.profile: "shell-prod"`; `PERMISSION_GUARD_REVIEWER_DECISIONS_PROFILE`
  überschreibt das Profil. Die alten vier Modellfelder/Env-Overrides bleiben als
  strenger Legacy-Pfad für Altkonfigurationen und Tests erhalten. Deploy-Skripte
  und `package.json` nehmen Katalog und Validator mit; `deploy.ps1` hat neuen
  SHA256-Pin `11c6bceb…` in `src/guard.js` (nächster Deploy von Hand). Tests
  `1166/1166` (`tests/test.mjs`, +10 Katalogprüfungen). Doku:
  `docs/adr/0005-decider-katalog-und-profile.md`,
  `docs/decision-benchmarks-vergleich-2026-12.md`, README-Operation und
  SECURITY-Datenfluss ergänzt.
- **Nemotron-3.5-GGUF-Evaluierung 16.12.2026:** Neuer Bericht
  `docs/nemotron-content-safety-offene-punkte-2026-12.md` (Other-Kandidaten:
  kein `Other` in 3 Fällen; deutsche Fälle 8/8 erwartete Labels, identisch zum
  EN-Kontrolllauf; Ternary-Bonsai-27B-Judge nach Adapter §D: 19/19 valides JSON,
  15/16 Labels, G6 borderline), datierter Nachtrag in `PLANUNG.md` und
  Memories-Block. Keine Änderung an Guard-Code, Laufzeitkonfiguration oder
  Deploy; Vision/mmproj und Raw über llama-server als geschlossen festgehalten.
- **Doku-Abschluss 16.12.2026:** `README.md`/`README_de.md` (Operation auf
  Zwei-Modi-Stand: `decisions`-Produktiv-Default, lokale Backends optional),
  `METHODOLOGY.md`/`METHODOLOGY_de.md` (datiertes Update nach der
  Kev-Evaluation), `docs/adr/0004-openrouter-decider-statt-kev.md` (neu),
  `PLANUNG.md` (Sessionabschluss 2026-12-16), `MEMORIES.md` (Sessionblock).
- **Phase 3a: Remote-Entscheider hinter strikter Redaktion (14.12.2026, nicht
  scharf geschaltet, nicht deployed):** Neuer Shell-Backend-Typ `decisions`
  in `src/reviewer.js` gegen den festen Endpunkt der OpenRouter Decisions
  API, nur für die zwei `:free`-Modelle `pplx-decider-v1.3:free` und
  `pplx-decider-flash-v1.3:free`. Standardmäßig aus; Aktivierung braucht
  `shellBackend: "decisions"` plus `decisions.enabled: true` und den
  Schlüssel nur als Umgebungsvariablenname. Versandt wird ausschließlich
  redigierte Struktur (Verb, Schalternamen, Pfad-Rollen
  PROJECT/TEMP/PROTECTED/OUTSIDE) aus einer Allowlist - nie Befehlstext,
  Pfade, Literale oder URLs; nicht klassifizierbare Segmente bleiben lokal
  bei `ask` ohne Aufruf. Fehlerkette mit einer gemeinsamen Deadline,
  höchstens einem Flash-Versuch (nur technisch/modellspezifisch, nie als
  Zweitvotum) und strikter Antwort-Typprüfung. MCP bleibt lokal
  (`off`/`decisions`/unbekannt = `ask` ohne Aufruf); lokaler Start und
  Warmup laufen nur, wenn ein lokales Backend sie braucht. Config-Blöcke in
  `src/shell-reviewer.config.json` und `shell-reviewer.config.example.json`,
  Offline-Fälle in `tests/test.mjs`, synthetischer Schatten-Treiber
  `tests/bench-decisions.mjs`. Der produktive Guard bleibt unverändert der
  lokale Kev; Scharfschaltung ist Phase 4. Nachträge aus dem Re-Review
  (Freigabe mit Auflagen, weiterhin nicht scharf geschaltet und ohne
  Online-Nachweis): Wrapper-/Zuweisungs-Präfixe (`env`, `exec`,
  `VAR=value`, führendes `&`) werden nicht mehr still abgestreift, sondern
  machen das Segment unklassifizierbar; die Choice-Konsistenzgrenze trägt
  ein Float-Epsilon; `Add-Content` ist als PS-Verb klassifiziert
  (übrige `Add-*` bleiben unklassifizierbar). Der Standardname der
  Key-Variablen wurde auf `OPENROUTER_API_KEY` umgestellt (Nutzerentscheid;
  kein Online-Lauf damit belegt). Phase 4 (15.12.2026): scharf geschaltet
  (`shellBackend: decisions`, `mcpBackend: off`, `decisions.enabled: true`),
  deployed via `scripts/deploy.ps1`, lokaler Kev-Reviewer und Watchdog
  stillgelegt/deaktiviert; Nachweis an der deployed Kopie synthetisch
  bestanden (allow/ask, Kosten 0). Rollback über `systemone`/`local` in der
  Config plus Neustart von Kev/Watchdog (Details im COMPACTIONS-Eintrag;
  Rollback-Wert ist `systemone`, nicht „local“). Paid-Backup-Kette
  (15.12.2026): free-decider → free-flash → paid `pplx-decider-v1.2` →
  paid `liquid/d1.2` → ask, Paid nur nach technischer Erschöpfung der
  Free-Kette, Deckel 0,001 USD/Call, alle Positionen fest `/api/v1/decisions`.
  Korrekturen Runde 3: Paid-Kosten strikt 0 ≤ cost ≤ Deckel (negative Kosten
  sind Fehler), `SECURITY.md`-Datenfluss auf den Remote-Decisions-Pfad
  korrigiert. Klarstellung: Der 0,001-Wert ist eine nachträgliche
  Akzeptanzgrenze (Urteile darüber werden verworfen; Kosten entstehen mit
  dem Call) — wirksame Ausgabenbremse ist das Key-Limit des Betreibers.
  Monitoring-Ausbau: decisions-Logzeile mit `kind`/`attempts`/`paid`/`cost`,
  `src/stats.mjs` mit decisions-Aggregaten je Modell, Vergleichsdatei
  `docs/decider-vergleich-2026-12.md`. Zählregel korrigiert: `attempts`
  zählt erst ab echtem fetch-Aufruf, verworfene Paid-Kosten zählen in
  `costTotal` mit, kaputte decisions-Zeilen laufen in stats als
  `brokenDecisions` statt als Entscheidungen.
- **Session-Umzugsbackup lokal archiviert (04.12.2026):** Das Backup des
  Umzugs vom alten Pfad `AI+IDE-Hints/tools/permission-guard` nach
  `permission-guard` enthält 122 Sitzungsdatensätze und Nachrichtenzahlen,
  aber keine Chat-Inhalte. Die Datei stammt aus `%TEMP%\opencode`, ist ein
  Arbeitsbeleg und bleibt unversioniert; sie ist nicht Teil des Repositories.
- **Release `v0.1.0` veröffentlicht (04.12.2026):** GitHub Release `Latest`
  mit Notizen aus `staging/release-notes-0.1.0.md`, Tag `v0.1.0` auf
  `8ac2111` (Merge von PR #41). `package.json` bleibt bei
  `"version": "0.1.0"` und `"private": true`; kein npm-Publish.
- **Shield-Metadaten im Audit (03.12.2026, A):** Bei einem Treffer der
  statischen Formatkollisionen schreibt der Ergebnis-Schild einen eigenen
  Audit-Datensatz `kind: "shield"` — nur im Modus `annotate` und nur bei
  Treffern. Er steht getrennt vom Entscheidungsdatensatz, damit auch
  `execute`-Aufrufe (Code Mode) für die Triage sichtbar werden, und enthält
  ausschließlich Metadaten: die vollständige Familienliste, höchstens drei
  Positionen als `{family, part, line}` und `truncated`. Gezählt wird über
  `\n`, `\r`, `\r\n` (einmal), `\u2028` und `\u2029`; `part` zählt nur
  Textteile, nicht Indizes im `content`-Array. Kein Ergebnistext, kein Auszug,
  kein Digest — ein Ergebnis-Hash wäre Korrelationsbedarf ohne Nutzen und
  bliebe, wenn auch gekürzter, Ergebnisinhalt. Geändert: `src/guard.js`
  (`injectionPositions`, `INJECTION_FAMILIES`), `src/index.js` (Datensatz,
  Fehlerpfad über `onError`), `src/diagnostics.js` und `src/index.js`
  (Diagnose-Ablage je Schreiben aufgelöst; `setLogDirForTest`/
  `setAppendRecordForTest` sind reine Test-Seams ohne Env-Schalter),
  `tests/test-index.mjs` (Metadaten-, Ketten-, Digest- und
  `mcp-report`-Fälle), `METHODOLOGY.md`/`METHODOLOGY_de.md` (Audit-Abschnitt),
  `SECURITY.md` (`kind:"shield"`, keine Inhalte, kein Digest),
  `docs/adr/0002-reviewer-und-sandbox.md` (Nachtrag), `PLANUNG.md`,
  `COMPACTIONS.md`. `node tests/test.mjs` 1094/1094,
  `node tests/test-index.mjs` 106/106.
- **Issue-Formulare und Discussions (02.12.2026):** `.github/ISSUE_TEMPLATE/`
  enthält `bug_report.yml` (Befehl/MCP-Aufruf, tatsächliche Entscheidung samt
  Grundzeile, Erwartung, Version, Laufzeit, OS, Konfiguration ohne Schlüssel),
  `question.yml` (konkrete Frage mit Kontext) und `config.yml` (leere Issues aus,
  Verweise auf Discussions und die private Security-Meldung). Beide Formulare
  erinnern an das Entfernen von Geheimnissen und persönlichen Pfaden; das
  Bug-Formular erlaubt ausdrücklich deutsche Berichte. Discussions sind im Repo
  aktiviert.
- **Beispiel für die statische Ebene (02.12.2026):**
  `docs/opencode.permissions.example.jsonc` zeigt den Auszug aus
  `~/.config/opencode/opencode.jsonc`, der mit dem Guard zusammenspielt:
  vertraute Projekt- und Temp-Ordner erlaubt, Geheimnis- und
  Konfigurationspfade gesperrt, alles andere `ask`; dazu die Regeln „letzte
  passende Regel gewinnt", „`policies` können nur verbieten" und „ein `allow`
  erzeugt keine Guard-Logzeile". Die Pfade sind Platzhalter, nicht die
  Live-Konfiguration.
- **Deploy-Aufruf nur mit Rückfrage (02.12.2026):** `deploy.ps1` kopiert in die
  schreibgeschützten Laufzeitordner; seine Ziele entstehen aus `$HOME` und
  `$PSScriptRoot`, die der Guard bewusst nicht auflöst. Die Inhaltsbewertung
  endete deshalb immer bei `deny` — auch ein vom Nutzer freigegebener Aufruf war
  über den Agenten unmöglich. `src/guard.js` kennt jetzt genau eine Ausnahme
  (`pinnedDeployScript`, `DEPLOY_SCRIPT_SHA256`): Pfad
  `<Projekt>\scripts\deploy.ps1` (auch über `tools\permission-guard\scripts\…`
  im äußeren Repo), ein zum gepinnten SHA256 passender Dateiinhalt und höchstens
  `-NoProfile`/`-NoLogo` vor `-File` sowie `-Check`/`-SkipTests` danach. Das
  Urteil ist immer `ask`, nie `allow`; andere Pfade, `-Target`, Umleitungen, ein
  anderes Arbeitsverzeichnis oder geänderter Inhalt fallen auf die normale
  Bewertung zurück, die für diese Datei `deny` lautet. `test/test.mjs` um neun
  Fälle ergänzt (1080/1080), `README.md`/`README_de.md`, `METHODOLOGY.md`,
  `SECURITY.md` und `AGENTS.md` beschreiben die Ausnahme. Ein Deploy nach einer
  Änderung an `deploy.ps1` läuft von Hand, solange der laufende Guard noch den
  alten Hash hält.

- **`opencode.json` versioniert (27.11.2026):** Die Datei war lokal vorhanden,
  aber nie aufgenommen. Sie lädt `SECURITY.md`, die globale
  `~/.agents/references/harness-threat-model.md` und die harness-spezifische
  `~/.config/opencode/SECURITY-OPENCODE.md` in den Workspace-Kontext. Nur
  Schema-Verweis und `instructions`-Liste, keine Zugangsdaten.
- **`src/shell-reviewer.config.json` als versionierte Quelle (21.11.2026):**
  Die Laufzeitkonfiguration des Reviewers lag bisher nur unter
  `~/.config/opencode/plugins/permission-guard/` und war damit nicht prüfbar.
  Der Bench im Repo las deshalb die eingebauten Defaults (`shellThreshold`
  0,65), während der Betrieb mit 0,50 entschied — 20/23 statt 23/23 im
  Shell-Bench. Die Datei liegt jetzt in `src/`, wird per `deploy.ps1` ins Ziel
  kopiert und per SHA256 verglichen. `.gitignore` sperrt nur noch die
  Wurzeldatei. Werte: `shellThreshold` 0,50, `mcpThreshold` 0,70,
  `resultShield` `annotate`, `gitShadow` `shadow`, Modell `kev-4b`.

- **Grenz-Markierung für MCP-Ergebnisse (20.11.2026, G1):** `index.js` umschließt
  im `execute.after`-Hook die Textinhalte von MCP-Ergebnissen mit
  `[ud-<id>]…[/ud-<id>]`, entschärft vorhandene `[ud-`-Marker im Text zu
  `[ud_` (Spoofing-Schutz) und ergänzt über `session.hook("context")` eine
  Systemanweisung, dass der Inhalt Daten und keine Anweisung ist.
  Dateiinhalte bleiben unberührt. Schalter
  `PERMISSION_GUARD_RESULT_SHIELD` mit `off` (Standard), `annotate` und `scan`.
  `test-index.mjs` 35/35 (vier neue Fälle).
- **Deny-Limits (20.11.2026):** `index.js` zählt je Sitzung die Rückfragen.
  Drei in Folge oder zehn in den letzten fünfzig werden zu `deny` mit einer
  Meldung, die die Zahl nennt; `allow` und `deny` setzen die Folge zurück. Der
  Zähler wird bei jedem `session.execution.started` geleert, das Limit gilt
  also je Turn. Schwellen über `PERMISSION_GUARD_DENY_CONSECUTIVE`,
  `PERMISSION_GUARD_DENY_RECENT` und `PERMISSION_GUARD_DENY_WINDOW`
  verstellbar. Gezählt wird jede `ask`, nicht nur die des Modells — bei uns ist
  jede davon eine Rückfrage, die weggeklickt werden muss.
  `test-index.mjs` 29/29 (sechs neue Fälle). Ein aktiver Turn-Abbruch ist nicht
  umgesetzt.
- **Vier Achsen in der Shell-Prüfung (20.11.2026):** `reviewer.js` stellt im
  selben `/v1/systemone`-Request drei weitere `noul`-Fragen — `sensitive`
  (private Daten allgemein, breiter als `secrets`), `untrusted` (Code oder
  Inhalt aus fremder Quelle) und `obscured` (verschleiert oder kodiert). Eine
  Freigabe braucht `reads ≥ shellThreshold` **und** jede Achse unter ihrer
  Grenze; eine fehlende Antwort ist eine Rückfrage. Neue Schwellen
  `sensitiveThreshold`, `untrustedThreshold`, `obscuredThreshold` (je 0,5,
  Band über 0 bis 0,5). `bench-shell` 23/23 einstimmig, `bench-model` 14/14,
  `test.mjs` 962/962 (sieben neue Fälle). Mit Clef-Flash gemessen: `untrusted`
  0,973 für einen heruntergeladenen Skript-Aufruf, `obscured` 0,955 für `-enc`,
  `sensitive` 0,443 neben `secrets` 0,955 beim privaten Schlüssel.
  **Grenze:** Nur der Decision-Modell-Typ `clef` legt alle Fragen in einen
  Prompt; llama.cpp kennt sieben Typen, bei den anderen entsteht ein Prompt je
  Frage. Gemessen ist ausschließlich Clef-Flash. Beide READMEs empfehlen
  deshalb ein Clef-Modell und nennen die Prüfung über die GGUF-Metadaten
  (`<arch>.decision.type`), weil ein Dateiname kein Beleg ist. Geprüft am
  20.11.2026: Nur `ggml-org/Clef-Flash` und `ggml-org/Kev-4B` sind
  SystemOne-fähig; `NANI-Nithin/clef-flash` (nur Language Tower),
  `Jev-Omni` (Python-Adapter) und `Jeff-1.1` (Jev-Format) nicht. Ein fehlendes
  Metadatum kann auch am Quantisierer liegen; bei diesen drei Fällen belegt die
  Original-Karte, dass der Decision-Head separat liegt oder fehlt.
- **Kev-4B gemessen (20.11.2026):** Q4_K_M (2,83 GB) trifft mit
  `shellThreshold` 0,50 alle 23 Shell-Fälle; mit Clef-Schwelle 0,65 nur 20/23.
  Q8_0 (4,18 GB) trifft 22/23 (`write-git-add` 0,495). Die Schwellen sind
  modellabhängig. `-np 5 --kv-unified` brachte bei fünf kurzen Anfragen keinen
  Gewinn (Faktor 1,01–1,03). Weitere Modelle aus der ggml-Collection stehen als
  Vormerk in `PLANUNG.md`.
- **`pdftotext` und `pandoc` (20.11.2026):** `guard.js` prüft beide mit eigenen
  Funktionen statt über `READ_BINARIES`. `pdftotext` gilt als lesend, solange
  keine Ausgabedatei folgt (oder `-` als Ziel steht); die 14 Optionen mit
  eigenem Wert werden übersprungen. `pandoc` gilt nur ohne `-o`, `-L`, `-F`,
  `-d`, `--pdf-engine` und `--extract-media` als lesend — diese Optionen
  schreiben eine Datei oder starten fremden Code, `--sandbox` verhindert das
  nicht. Grundlage sind die Hilfetexte von Poppler 26.09.0 und Pandoc 3.14.
  `test.mjs` 955/955 (17 neue Fälle); `README.md`, `README_de.md` und
  `PLANUNG.md` nachgezogen.
- **P2-Beobachtung ausgewertet (20.11.2026):** `PLANUNG.md` hält das Ergebnis
  des Beobachtungsfensters 13.–19.11.2026 fest (136 Entscheidungen, 17
  Werkzeuge, vier angewendete `ask` → `allow`, F-Kriterien wegen fehlender
  schreibender Werkzeuge unentschieden, kein Guard-Fehler).
- **Lese-Werkzeug ohne Verb (20.11.2026):** `guard.js` führt
  `MCP_READ_ONLY_TOOLS` mit `open-knowledge_exec`; das Werkzeug gilt damit als
  `read` und erreicht Ebene 3 nicht mehr. Die Liste ist bewusst nach exaktem
  Namen sortiert, weil `exec` allein bei anderen Servern Code ausführt.
- **Aufwärmlauf wiederholt sich (20.11.2026):** `reviewer.js` versucht eine
  geschlossene Verbindung (`ECONNREFUSED`) bis zu fünfmal im Abstand von
  500 ms und nennt den Code im Log; andere Netzfehler bleiben einmalig.
- **Schreibende MCP-Werkzeuge (20.11.2026):** `mcp-cases.jsonl` prüft drei
  Fälle (`open-knowledge.write` im Projekt, mit `../` daraus ausbrechend, und
  `open-knowledge.delete`). Ergebnis: der Guard fragt in allen drei Fällen und
  unterscheidet das Ziel nicht — anders als die Shell-Prüfung, die außerhalb
  des Projekts verweigert. `bench-mcp.mjs` führt jetzt 36 Fälle (11 Verbote).
- **Pfadabgleich für MCP (20.11.2026):** `guard.js` führt `mcpOutsidePaths()`;
  `mcpVerdict(criteria, input, scope)` verweigert `write` und `destructive`,
  deren Zielpfad außerhalb von Projekt, Temp und vertrauten Ordnern liegt.
  Geprüft werden die Zielfelder (`path`, `file`, `folder`, `output`, `target`,
  `cwd`, …), nicht `source`. Innerhalb bleibt es `ask`. `index.js` übergibt
  Projekt, Temp und Wurzeln aus `guardOptions`. `mcp-cases.jsonl` wächst auf 40
  Fälle (15 Verbote) mit `open-knowledge`, `xlsx-tools-mcp` und
  `libreoffice-calc`. Live belegt nach dem Deploy: Ziel außerhalb → `deny`,
  keine Datei; Ziel im Projekt → `ask`, Rückfrage erschien. Einzelheiten in
  `COMPACTIONS.md`.
- **Compaction (20.11.2026):** `COMPACTIONS.md` hält Sitzungsziel,
  Entscheidungen, die Korrektur der eigenen Fehlaussage zum Audit-Feld
  `layer`, den Live-Beleg und den nächsten Schritt fest (Compaction
  20.11.2026 / 15:21).

- **Größenlimit, Geheimnisfrage und Modellstapel (20.11.2026):** `guard.js`
  verweigert MCP-Argumente über 32000 Zeichen (`deny`), außer der Werkzeugname
  belegt eine Leseabsicht und es gibt keinen Geheimnisverdacht; `reviewer.js`
  macht aus einer fehlenden Secrets-Antwort `ask` statt `allow` und aus dem
  Serverfehler „input … is too large to process" `deny` (andere Serverfehler
  bleiben `ask`, Shell- und MCP-Pfad). `test.mjs` (934/934), `bench-mcp.mjs`
  (33/33, 11 Verbote), `mcp-cases.jsonl` und `AGENTS.md` folgen; `README.md`
  und `README_de.md` beschreiben den Stand, `SECURITY.md` nennt die Ausnahme
  von der Rückfrage-Zusage, `docs/adr/0002-reviewer-und-sandbox.md` trägt die
  Begründung als Nachtrag. `start-reviewer.ps1` übergibt für das
  Entscheidungsmodell `-b 4096 -ub 4096` (neue Parameter `-Batch`/`-Ubatch`,
  Standard 4096) und übersteuert damit `batch-size`/`ubatch-size` aus
  `%APPDATA%\llama.cpp\config.ini`, die für Chatmodelle unverändert bleiben;
  beide READMEs nennen die Stapelgrenze unter „Grenzen/Limits". Gemessen mit
  `ubatch` 1024/2048/4096: die nutzbare Eingabe liegt zwischen 5000 und 6000,
  zwischen 12000 und 16000 bzw. zwischen 24000 und 32000 Zeichen; die
  GPU-Belegung beträgt bei 4096 rund 7,1 GB von 16,3 GB.

- **Zeilenenden und BOM (18.11.2026):** `.gitattributes` setzt den Standard
  `* text=auto eol=lf` und nimmt Binärdateien (`*.png`, `*.jpg`, `*.jpeg`,
  `*.gif`, `*.ico`, `*.gguf`, `*.woff`, `*.woff2`) aus; die bisherigen
  Endungsregeln bleiben. `.editorconfig` beschreibt denselben Stand für
  Editoren (UTF-8 ohne BOM, LF, Abschlusszeile; PowerShell 4 Leerzeichen;
  Markdown behält Leerzeichen am Zeilenende). `scripts/enable-hooks.ps1` setzt
  pro Klon zusätzlich `core.autocrlf false` und `core.eol lf`. `ci.yml` hat den
  neuen Job `zeilenenden`: `git ls-files -z --eol` lässt CRLF in getrackten
  Textdateien scheitern, eine Prüfung auf `EF BB BF` meldet BOM-Dateien;
  gemeldet wird nur der Dateiname.
- **Dependabot (18.11.2026):** `.github/dependabot.yml` aus dem
  Eltern-Repository übernommen: `pip` (findet `requirements-dev.txt` über den
  Dateinamen) und `github-actions`, wöchentlich, höchstens fünf offene
  Pull-Requests.
- **Schlüsseldateien als Geheimnispfad (18.11.2026):** `guard.js` ergänzt
  `SECRET_PATHS` um die Endungen `*.pem`, `*.key`, `*.ppk`, `*.pfx`, `*.p12`,
  `*.asc`, `*.ovpn`, `*.kdbx`; ein Treffer bleibt `ask` mit dem Grund
  `Geheimnis: Schlüsseldatei`. Das Muster verlangt Punkt und Trennung, `keys.txt`
  bleibt lesbar.
- **Ausnahmen der Schreibfreigabe (18.11.2026):** `guard.js` lässt einfaches
  Erstellen und Überschreiben im Projekt weiterhin ohne Rückfrage durch, nimmt
  aber Ziele unter `.git/`, `.githooks/` und `.github/` sowie die Dateien
  `shell-reviewer.config.json` und `opencode.jsonc` aus. Diese bleiben `ask`
  mit statischem Grund (`geschützte Ablage …`, `Konfigurationsdatei`); Löschen
  und Rekursion ändern sich nicht.

- **Skill-Baseline ergänzt (17.11.2026):** `hook-regeln.yml` prüft den Push-/PR-Bereich mit demselben `pre-push`-Hook lokal (gitleaks 8.30.1, `GITHOOKS_TEST_GATE=0`, fail closed bei unlesbaren Revisionen); der Verhaltensproben-Schritt des Eltern-Repositories entfällt, weil `tools/githooks-test/` hier nicht existiert. `scripts/enable-hooks.ps1` setzt `core.hooksPath .githooks` pro Klon. `requirements-dev.txt` pinnt `pip-audit==2.10.1`; `ci.yml` führt `pip_audit --strict` im Python-Job aus. Ruff prüft jetzt die Bandit-`S`-Regeln; `assert` (`S101`) und `subprocess` (`S603`) sind in `tests/*` ignoriert, der Produktivcode war schon sauber.

- **`tmp_path`-Workaround, repo-übergreifend ausgerollt (21.11.2026):**
  Pytest legt `tmp_path`-Verzeichnisse mit `mode=0o700` an; die
  Codex-Windows-Sandbox kann danach nicht mehr darauf zugreifen. Das ist ein
  Fehler der Sandbox, kein Projektfehler; er ist gemeldet und dort noch offen
  (Vergleich: `CHANGELOG.md` im Nachbar-Repo `../codex-picker`). Die
  `tests/conftest.py` überschreibt daher `tmp_path` und legt pro Test einen
  Ordner unter `tests/artifacts/` (git-ignoriert) an. Die Konvention steht in
  `AGENTS.md`, die Entscheidung in `docs/adr/0003-tmp-path-workaround-codex-sandbox.md`.
  Fällt der Sandbox-Fehler weg, entfällt die Fixture ohne Änderung an den Tests.
  `tests/test_codex_guard.py`: 149 bestanden, 1 übersprungen.

### Geändert

- **P1-09 MCP-Schreiben mit beweisbarem Projektziel (23.12.2026):** Ein
  `write`-/`destructive`-Aufruf ist nicht mehr pauschal `deny`, sondern `ask`,
  wenn alle Zielfelder absolute lokale Pfade tragen, die physisch innerhalb
  von Projekt-, Temp- und Vertrauenswurzeln auflösen (`src/guard.js`:
  `mcpAbsoluteWriteTargets`/`mcpVerdict`). Außerhalb, relativ, variabel,
  physikalisch unlösbar oder fehlende Ziele bleiben `deny`; seit Review B1
  (23.12.2026) gilt das auch für den Mischfall, in dem neben einem beweisbaren
  Ziel ein Zielfeld einen nicht absoluten Wert trägt. Ein `allow` aus diesem
  Ast gibt es nicht. `tests/mcp-cases.jsonl` wächst auf 54 Fälle mit
  `path`-Schema (ein Fall behält `file_path`), `tests/bench-mcp.mjs` erwartet
  11 `allow`, 10 `ask`, 31 `deny`, 2 `model`; `tests/test.mjs` prüft die
  Verzweigung (`mcpP1Checks`). Doku: `SECURITY.md`, `METHODOLOGY*.md`,
  `README*.md`, `docs/adr/0008-mcp-schreiben-projektziel-ask.md`, `PLANUNG.md`.
- **Decider-Ketten-IDs als exakte API-Slugs (16.12.2026):** In
  `docs/adr/0004-openrouter-decider-statt-kev.md`, `README.md`/`README_de.md`,
  `METHODOLOGY.md`/`METHODOLOGY_de.md` und `PLANUNG.md` steht die Kette jetzt
  mit den vollständigen OpenRouter-API-IDs (`perplexity/...`, `liquid/d1.2`).
  `src/shell-reviewer.config.json` (`_decisions`) nennt zusätzlich den
  Unterschied zum OpenCode-Provider-Präfix `openrouter/`; eine abweichende ID
  deaktiviert das Backend (fail-closed). Ältere Changelog-/Memories-Kurzformen
  bleiben als Historie unverändert; die Präzisierung steht in diesem Eintrag
  und im neuen Memories-Block.
- **Umzug in ein eigenes Wurzelverzeichnis (04.12.2026):** Das Repo liegt
  nicht mehr unter `AI+IDE-Hints/tools/permission-guard`, sondern eigenständig
  in `~/Python-Projekte/permission-guard`. Nachgezogen sind nur aktive
  Pfadangaben: `README.md`/`README_de.md` (Quelle und Deploy-Aufruf),
  `SECURITY.md` (Deploy-Pfad-Hinweis), `METHODOLOGY.md`/`METHODOLOGY_de.md`
  (Aufruf von `src/skill-verdicts.mjs`), der Kopfkommentar von
  `scripts/deploy.ps1` samt neuem `DEPLOY_SCRIPT_SHA256` in `src/guard.js`,
  zwei Kommentare in `classifyNode` sowie der Nachbarverweis in `AGENTS.md`
  (`../codex-picker` → `../AI+IDE-Hints/tools/pareto-llm-picker`). Historische
  Blöcke bleiben unverändert. Der erste Deploy nach dieser Änderung läuft von
  Hand, weil die laufende Kopie noch den alten Hash hält.
- **Sichtbarkeit der Formatkollisionen eingegrenzt (03.12.2026, D):** Vor der
  Grenze genannt werden nur noch die fünf starken Familien — Chat-Marker,
  `[INST]`-Marker, Werkzeug-Rahmen, die eigene `[ud-`-Grenze und unsichtbare
  Steuerzeichen. Rollenzeilen (`user:`, `### System:`) bleiben im Log und im
  Audit, erscheinen aber nicht mehr im Ergebnistext; der Systemhinweis sagt
  jetzt ausdrücklich, dass der `[verdacht: …]`-Prefix ein Hinweis und keine
  Grenze ist und dass andere Kollisionen bei aktivem Log/Audit protokolliert
  werden können. Erkannt wird auf dem Originaltext vor der Entschärfung, damit
  die Familie `grenze` nicht verlorengeht. Geändert: `src/index.js`
  (`SHIELD_VISIBLE`/`SHIELD_LOG_ONLY`, `SHIELD_NOTICE`, Textteil-Zähler),
  `src/guard.js` (Kommentar zur Erkennung ohne Blockade),
  `tests/test-index.mjs` (Rollenformen, starke Familien, Systemhinweis,
  Vertragstest gegen die Familienliste), `tests/test.mjs`,
  `METHODOLOGY.md`/`METHODOLOGY_de.md` (G2-Abschnitt), `SECURITY.md`
  (Hinweis statt Grenze, Test-Seams),
  `docs/adr/0002-reviewer-und-sandbox.md` (Nachtrag, alter Satz als überholt
  markiert), `PLANUNG.md` (Ist-Zustand, G2-Triage, Nachtrag),
  `COMPACTIONS.md` (neuer Block). `node tests/test.mjs` 1094/1094,
  `node tests/test-index.mjs` 106/106.
- **PLANUNG auf Stand 03.12.2026 (03.12.2026):** Ist-Zustand und offene Punkte
  sind gegen den heutigen Stand geprüft: 202 Commits, PR-Workflow bis #40,
  `tests/`-Umzug, Deploy-Pin `98afbb0b…`, 1080 Node-Tests vor A/D (siehe
  Eintrag oben für den Stand danach), `MCP_GATING_MODE`
  `active`, Issue-Formulare und Discussions, Release-Draft `v0.1.0`. Erledigt
  sind damit Dateiwerkzeug-Entscheidung und Bench-Grundlage; neu offen ist nur
  die Release-Veröffentlichung. Zwei widersprüchliche Altstellen (P0-9,
  Warmup-Kaltstart) tragen jetzt einen Verweis auf ihre Erledigung; der
  Nachtrag am Ende fasst die Welle zusammen.
- **`ship.ps1` fragt Rulesets ab statt blind zu warten (02.12.2026):** Die
  60-Sekunden-Wartezeit auf Required Checks entfällt; `scripts/ship.ps1` fragt
  vorab `repos/{owner}/{repo}/rulesets` ab und wechselt bei 403 sofort auf alle
  Checks. Der Laufzeit-Fallback für Token-Scope-Fehler bleibt. Nach
  `gh pr merge` entscheidet der PR-Status, nicht der Rückgabecode:
  `state != MERGED` bricht ab; ein fehlgeschlagener Branchwechsel nach
  erfolgreichem Merge wird als solcher gemeldet (Vorfall PR #12, 02.12.2026).
  Quelle: Parent `CHANGELOG.md` Zeile 9–13 (verlinkt, nicht kopiert).
- **Testordner vereinheitlicht (02.12.2026):** `test/` (Node) und `tests/`
  (Python) lagen nebeneinander. Alle Node-Tests, Messwerkzeuge, Falllisten und
  Fixtures liegen jetzt unter `tests/`; `test/` ist entfallen. Mitgezogen:
  `package.json` (`files` und Skripte), `ci.yml`, `guard.yml`, `CODEOWNERS`,
  `.githooks/test-gate.conf` (Präfix und Testbefehl), `deploy.ps1`/`deploy.sh`,
  `src/guard.js` (Pfadabzug `src/`/`tests/`), Kommentare in `src/`, README,
  METHODOLOGY, CONTRIBUTING und `tests/test_codex_guard.py` (Pfad zu
  `shared-cases.jsonl`). `deploy.ps1` hat dadurch einen neuen SHA256-Pin
  (`98afbb0b…`); der erste Deploy danach läuft von Hand. Befund am Rande:
  `deploy.sh` rief `$SCRIPT_DIR/test.mjs` auf — das zeigte auf die Repo-Wurzel,
  nicht auf den Testordner; jetzt `$SCRIPT_DIR/tests/test.mjs`.
  Prüfung: `test.mjs` 1080/1080, `test-index` 45/45, `test-wiring` 13/13,
  `bench-mcp` 40/40, `pytest` 153 passed/1 skipped, Ruff, Ruff-Format und
  Pyright je Exitcode 0.
- **README mit Ablaufdiagramm (02.12.2026):** Die Einleitung in `README_de.md`
  beschreibt jetzt die Ebenen — statische `permissions` in
  `~/.config/opencode/opencode.jsonc`, Hooks und Gates, lokales Modell als
  Reviewer — und zeigt den Entscheidungsweg als ASCII-Diagramm: statische Regel →
  Guard → Reviewer mit `allow`/`deny`/`ask` je Stufe. `README.md` ist
  gleichgezogen. Dabei korrigiert: Pfad-Tippfehler `~/.condig` → `~/.config`,
  „Des weiteren“ → „Des Weiteren“, „Zweifelfälle“ → „Zweifelsfälle“.
- **README entdoppelt, Detailwissen in der METHODOLOGY (02.12.2026):** Aus
  `README.md`/`README_de.md` sind „Problem“ und „Lösung“ zu einem kurzen
  Abschnitt „Problem und Lösung“ zusammengefasst, der auf `METHODOLOGY.md`
  verweist. Die Abschnitte „Was erlaubt wird“ und „Was **nicht** erlaubt wird“
  stehen jetzt in `METHODOLOGY_de.md` („Was erlaubt wird (Kurzform)“,
  „Was nicht erlaubt wird (Tabelle)“) und `METHODOLOGY.md` („What is allowed
  (short form)“, „What is not allowed (table)“). Neu in beiden METHODOLOGY-Dateien
  ist „Statische Ebene: die `permissions`“: wie `opencode.jsonc` mit dem Guard
  zusammenspielt (letzte Regel gewinnt, `policies` nur `allow`/`deny`, `allow`
  ohne Guard-Logzeile) und wo die Codex-Fassung verankert ist
  (`~/.codex/config.toml` mit `approval_policy`/`sandbox_mode`,
  `rules/*.rules`, `hooks/codex_guard.py`).
- **`AGENTS.md` auf Englisch (02.12.2026):** Inhalt unverändert — Prüfungen,
  Deploy samt SHA256-Pin, Fail-closed-Regel, Historie und der
  `tmp_path`-Workaround —, jetzt in der Repo-Sprache.
- **Supply-Chain-Härtung (28.11.2026):** In `permission-guard` und
  `python-project-template` sind alle Actions auf volle Commit-SHAs gepinnt,
  `persist-credentials: false` ist gesetzt, Dependabot nutzt
  `cooldown.default-days: 7`, und der zizmor-Advisory-Schalter ist entfernt.
  `uvx zizmor` meldet keine Befunde. `zizmor` und `dependency-review` sind in
  beiden Rulesets Required Checks; PRs `#33` und `#5` sind gemergt.
- **Deploy-Gate um `bench-mcp` erweitert (27.11.2026):** `deploy.ps1` und
  `deploy.sh` führen nach `test.mjs` auch `bench-mcp.mjs` aus und brechen bei
  Exitcode 1 ab. Eine veraltete MCP-Erwartung fällt damit vor dem Kopieren auf,
  nicht erst in der CI. Der Bench läuft ohne Netz und Modell in unter einer
  Sekunde; README und AGENTS nennen den Schritt.
- **`start-reviewer.ps1` mit 16384 Kontext und ohne Cache (27.11.2026):**
  `-c` sinkt von 32768 auf 16384, `-cram 0` begrenzt den Cache-RAM für
  Entscheidungsmodelle auf 0 MiB. Die Slot-Erklärung nennt jetzt 16384;
  Trailing Whitespace in den Kommentaren entfernt. Ohne neue Messreihe
  übernommen.
- **Lokale Notizen und Review-Artefakte ignoriert (27.11.2026):** `.gitignore`
  nimmt `docs/Anfangsprompt*.md`, `docs/Screenshot*.png`, die
  Satyajit-Abbildungen und `review/` auf; die Dateien bleiben auf der Platte.
- **Skriptinhalt hinter `pwsh -File` (27.11.2026, Weg 2):** `src/guard.js`
  liest die `.ps1`/`.psm1`-Datei (bis 256 KiB, gültiges UTF-8, keine NUL-Bytes)
  und bewertet den Inhalt rekursiv mit denselben Pfadregeln wie einen sichtbaren
  Befehl. Relativ gilt der Arbeitsordner des Aufrufs, nicht das
  Skriptverzeichnis; `$PSScriptRoot` bleibt unauflösbar. Ein inneres `allow`
  ergibt `skriptausfuehrung: Inhalt geprueft`, ein inneres `deny`/`ask` wird
  durchgereicht. Rekursion bis drei Skripte mit Zykluserkennung über
  `realpath`, danach `ask`; unlesbare, zu große, binäre oder nicht UTF-8-kodierte
  Dateien ebenfalls `ask`. `.cmd`, `.bat`, `.sh` und `.py` bleiben `ask`;
  `pwsh -Command` bleibt unverändert. `-WorkingDirectory` bei `-File` bleibt
  Rückfrage, weil es den Prozessordner verschiebt. `Set-StrictMode` und Attributzeilen
  zählen als Skript-Präambel. `[Environment]::CurrentDirectory` und
  `[System.IO.Directory]::SetCurrentDirectory` bleiben Rückfrage, weil sie den
  Prozessordner unverfolgbar verschieben. `test/test.mjs` 1063/1063 mit 30 neuen
  Fällen und Fixtures unter `test/fixtures/skripte/`.
- **`start-reviewer.ps1` startet nicht doppelt (21.11.2026):** Vor dem Start wird
  geprüft, ob bereits ein `llama-server` mit demselben Modellpfad und Port läuft
  (Kommandozeile). Wenn ja, wartet das Skript bis zu 120 s auf `/health` und
  meldet das geladene Modell aus `/v1/models`, statt einen zweiten Server zu
  starten. Am 21.11. hatten zwei Aufrufer im Abstand von 10 s je einen Server
  gestartet; beide luden 3,6 GB, einer bekam keinen Port, zusammen 12,7 GB
  Grafikspeicher. Beleg: Bei laufendem Server erkennt der zweite Aufruf
  `llama-server laeuft bereits (PID …)`, und es bleibt bei einem Prozess.
- **Antwortzeit des Servers berücksichtigt (21.11.2026):** `/health` und
  `/v1/models` antworten auch im Leerlauf in rund 2 s. Die Prüfungen liefen
  deshalb in einen 2-s-Timeout und hielten einen laufenden Server für
  abwesend — das war die Ursache des Doppelstarts. `start-reviewer.ps1` prüft
  jetzt mit 5 s, `ensureRunning` in `reviewer.js` mit 5000 ms statt 1500 ms.
- **`ensureRunning` startet den Reviewer wirklich (21.11.2026):** `spawn` lief mit
  `detached: true`. Unter Windows erzeugt das einen Prozess, der sofort wieder
  endet — belegt mit einem Dummy-Skript in vier Varianten: `detached: true`
  (mit `stdio: "ignore"` und mit Datei-Deskriptor) ergab keinen
  Selbstnachweis, `detached: false` lief in beiden Fällen. Folge: Der Server
  wurde nie vom Plugin gestartet, sondern immer erst vom Watchdog; der
  Aufwärmlauf lief deshalb bei jedem Kaltstart ins Leere, unabhängig vom
  Timeout. `detached` ist entfernt, `unref()` bleibt. `test.mjs` 1002/1002.
- **`start-reviewer.ps1` weicht bei belegter Log-Datei aus (21.11.2026):** Ist
  `permission-guard-reviewer-<port>.log` noch von einem Vorgänger gehalten,
  schreibt der Start nach `…<port>.<pid>.log`, statt abzubrechen. Am 21.11.
  kostete der Abbruch den ganzen Kaltstart: Der Aufwärmlauf lief 90 s ins Leere,
  der Watchdog startete erst zwei Minuten später. Zusätzlich schreibt
  `ensureRunning` die Ausgabe des Startskripts nach
  `%TEMP%\permission-guard-start.log`; vorher (`stdio: "ignore"`) war der
  Abbruch nirgends zu sehen.
- **Deploy nennt übersprungene Tests mit Grund (21.11.2026):** `deploy.ps1` und
  `deploy.sh` rufen pytest mit `-q -rs` auf. Die Kurzform `-q` zeigte nur das
  `s`; jetzt steht dabei, welcher Test übersprungen wurde und warum — derzeit
  `tests/test_codex_guard.py:244: POSIX: der Backslash ist ein
  Namensbestandteil`.
- **Aufwärmlauf wiederholt bis zur Deadline (21.11.2026):** `warmOne` in
  `reviewer.js` gab nach fünf Versuchen à 500 ms auf — 2 Sekunden. Der
  Kaltstart lädt 2,9 GB und braucht rund 34 Sekunden; live belegt am 21.11.:
  `setup: Aufwaermlauf fehlgeschlagen 2007 ms (TypeError: ECONNREFUSED)`,
  danach `ask (reviewer) TypeError`. Jetzt läuft die Wiederholung bis
  `warmupTimeoutMs` (Standard 90 s); bei Erfolg oder einem nicht wiederholbaren
  Fehler endet sie sofort. `test.mjs` 1002/1002 (ein neuer Fall: Server
  antwortet erst beim achten Versuch).
- **pytest-Optionen mit Schreibwirkung (P0-9, 21.11.2026):** `guard.js` prüft
  `python -m pytest` jetzt auf alle Optionen, die Dateien anlegen oder löschen:
  `--basetemp`, `--junit-xml`, `--junitxml`, `--html`, `--log-file`,
  `--result-log`, `--cache-clear`, `--pastebin`, `-o`, `--override-ini` und
  `--cov-report` in den Datei-Varianten (`html`, `xml`, `json`, `lcov`,
  `annotate`). Sie führen zu `unknown` mit `dangerParam`, also zur Rückfrage.
  Erlaubt bleiben `-p no:cacheprovider` (schreibt weniger) und
  `--cov-report term`/`term-missing`. Getrennte Form, `=` und `:` werden
  erkannt. `test.mjs` 1001/1001 (neun neue Fälle).
- **`start-reviewer.ps1` bricht statt zu hängen (21.11.2026):** Zwei Starts am
  21.11. blockierten je 10 bis 15 Minuten, weil eine fremde PowerShell-Sitzung
  die Log-Dateien offen hielt und `Start-Process -RedirectStandardOutput` beim
  Öffnen wartete. Das Skript prüft die beiden Log-Dateien jetzt vor dem Start
  (`FileShare::None`), wartet bis zu 10 s und bricht sonst mit Pfad und Hinweis
  ab; die `/health`-Schleife läuft gegen ein Gesamtbudget von 120 s und nennt
  bei Ablauf Log-Pfad und PID. Ein `Start-Job` mit `Wait-Job -Timeout` wurde
  versucht und verworfen, weil er in `pwsh -File` selbst hängen blieb.
  Beleg: Abbruch nach 11 s bei gehaltener Datei.
- **Stapel-Default in `start-reviewer.ps1` auf 2048 (21.11.2026):** `-Batch` und
  `-Ubatch` stehen jetzt auf 2048 statt 4096. Mit Kev-4B gehen auch mit 2048
  Eingaben bis 48.000 Zeichen durch (Status 200, 2,3 s), während der
  Compute-Puffer von 4297 auf 2149 MiB fällt; der KV-Cache bleibt bei 544 MiB
  für 32768 Token, weil `--kv-unified` einen gemeinsamen Puffer nutzt.
  `README.md`, `README_de.md`, `METHODOLOGY.md`, `METHODOLOGY_de.md` und der
  Nachtrag in `docs/adr/0002` nennen den neuen Wert.
- **`deploy.ps1` übernimmt die Konfiguration aus dem Repo (21.11.2026):** Liegt
  `src/shell-reviewer.config.json` vor, wird sie wie die Module flach ins Ziel
  kopiert und in den SHA256-Vergleich aufgenommen. `-ShellThreshold` und
  `-ResultShield` wirken dann nicht mehr und das Skript sagt das. Fehlt die
  Quelle, bleibt das alte Verhalten: Vorlage beim ersten Deploy erzeugen,
  später nur fehlende Schlüssel ergänzen.
- **Beide Benches nennen ihre Grundlage (21.11.2026):** `bench-shell.mjs` und
  `bench-model.mjs` geben vor dem Lauf Datei oder Defaults, Backend, Modell,
  Server und Schwelle aus. Anlass: Der Shell-Bench meldete 20/23, weil er mit
  0,65 statt 0,50 maß; die Zahl war ohne diese Zeile nicht einzuordnen.
- **`ship.ps1` kann einen abgebrochenen Lauf fortsetzen (21.11.2026):** Nach
  einem roten Check blieb der Lauf auf dem Wellen-Branch stehen; jeder weitere
  Aufruf brach an `Aktueller Branch ist 'welle-…', erwartet 'main'` ab. Steht
  `HEAD` jetzt auf einem `welle-*`-Branch, überspringt das Skript Branch-Anlage
  und `git reset --hard origin/main`, verwendet einen offenen PR weiter statt
  einen zweiten anzulegen und läuft dann Prüfungen, Merge und `main` nachziehen.
  Jeder andere Branch bricht mit klarer Meldung ab. Beide Pfade mit `-DryRun`
  geprüft.
- **`pre-commit` blockiert Benutzerpfade und Schlüsselmuster (21.11.2026):**
  Die kanonische Vorlage `~/.agents/references/githooks/pre-commit` prüft die
  hinzugefügten Zeilen jetzt auf `C:\Users\<name>\…`, `/Users/<name>/…` und
  Schlüsselmuster (`sk-…`, `oc_sk…`, `ghp_…`, `AKIA…`) — dieselben Ausdrücke
  wie der CI-Schritt „Keine Benutzerpfade und keine Schlüssel". Ausgegeben wird
  nur der Dateiname. Anlass: Zwei Pfadzeilen passierten `add47fd` und fielen
  erst in der CI auf. Die Kopie in diesem Repo ist nachgezogen (byte-identisch),
  ebenso in sieben weiteren Repos unter `~/Python-Projekte`; ein
  `.githooks/pre-commit.local` ist damit entfallen. `pre-push` und `commit-msg`
  in einigen Repos sind ältere Fassungen und wurden nicht angefasst. Nachweis:
  ein Commit-Versuch mit einer Testdatei wurde mit
  `COMMIT BLOCKIERT - Benutzerpfad …` abgewiesen.
- **`ship.ps1` übersteht den Start der Prüfungen (21.11.2026):** Unmittelbar
  nach `gh pr create` meldet `gh pr checks` „no checks reported" und endet mit
  Exit 1 — der erste Lauf von PR #18 brach daran ab. Das Skript wiederholt
  jetzt genau diese Meldung (5 s Abstand, höchstens 3 Minuten). Jede andere
  Rückmeldung — rote Prüfung, Netzfehler, Zeitüberschreitung — bricht sofort
  ab und nennt die Ausgabe.
- **`ship.ps1` wartet nur auf erforderliche Prüfungen (21.11.2026):**
  `gh pr checks --watch --required` statt `--watch`. Grund: GitHub ließ im
  Push-Lauf 44838614289 den fertigen Job „Zeilenenden und BOM" auf
  `in_progress` stehen, obwohl alle Schritte `success` meldeten — `--watch`
  wartete endlos, während die PR-Seite grün zeigte (erforderlich sind nur die
  vier `Tests (Node …)`-Kontexte und `actionlint`). Ein Fehlschlag unter den
  optionalen Prüfungen wird weiterhin gemeldet: eine zweite Abfrage sucht
  `state == "FAILURE"` über alle Prüfungen und bricht dann ab.
- **Module nach `src/`, Tests nach `test/` (21.11.2026, Stufe 2):** `guard.js`,
  `index.js`, `reviewer.js`, `audit.js`, `diagnostics.js`, `shadow.js` und die
  Berichtswerkzeuge `analyze.mjs`, `replay.mjs`, `stats.mjs`, `mcp-report.mjs`,
  `git-shadow-report.mjs`, `verify-audit.mjs`, `skill-verdicts.mjs` liegen unter
  `src/`; `test.mjs`, `test-index.mjs`, `test-wiring.mjs`, `smoke-reviewer.mjs`,
  `bench-mcp.mjs`, `bench-model.mjs`, `bench-shell.mjs` und die vier Falllisten
  unter `test/`. Die Tests importieren jetzt `../src/`; `test.mjs` 992/992
  (acht neue Fälle für die neuen Pfade).
- **Deploy liefert nur noch Laufzeitdateien (21.11.2026):** `deploy.ps1` und
  `deploy.sh` kopieren die Module, die Berichtswerkzeuge, `stats.mjs`, beide
  READMEs und die drei PowerShell-Skripte. Tests, Falllisten und Messwerkzeuge
  bleiben im Repo: sie importieren `../src/` und liefen im flachen Ziel ins
  Leere. Im Ziel liegen dadurch fünf veraltete Kopien (`test.mjs`,
  `smoke-reviewer.mjs`, `bench-model.mjs`, `shared-cases.jsonl`,
  `mcp-model-cases.jsonl`), die von Hand zu löschen sind — der Guard schützt
  sein Laufzeitverzeichnis und verweigert das Löschen.
- **`classifyNode` kennt die neuen Ordner (21.11.2026):** Eine führende Ebene
  `src/` oder `test/` wird abgezogen, bevor der Dateiname gegen
  `NODE_SELF_SCRIPTS` geprüft wird. Tiefer verschachtelte Skripte und fremde
  Namen bleiben `ask`.
- **`diagnostics.js` fehlte in `package.json` (`files`) (21.11.2026):**
  nachgetragen; `exports` zeigt auf `./src/index.js`, alle `scripts` auf die
  neuen Pfade.
- **Eigene Prüfskripte auch im Guard-Ordner erlaubt (21.11.2026):** Die
  `node`-Allow-Regel war auf `<workspace>\tools\permission-guard` verankert.
  Wurde direkt in diesem Ordner gearbeitet, entstand der doppelt verschachtelte
  Pfad; die eigenen Tests waren `ask`, und drei davon in Folge lösten das
  Deny-Limit aus. `classifyNode` prüft jetzt zwei Wurzeln — die bisherige und
  den Workspace selbst, wenn sein Name auf `permission-guard` endet.
  `NODE_SELF_SCRIPTS` enthält zusätzlich `test-index.mjs`, `test-wiring.mjs`,
  `bench-mcp.mjs`, `bench-model.mjs`, `bench-shell.mjs` und
  `smoke-reviewer.mjs`. `test.mjs` 985/985 (vier neue Fälle).
- **Skripte nach `scripts/` (20.11.2026):** `deploy.ps1`, `deploy.sh`,
  `start-reviewer.ps1`, `watchdog-reviewer.ps1`, `bench-reviewer.ps1` und
  `bench-quality.ps1` liegen jetzt unter `scripts/`. `deploy.ps1` und
  `deploy.sh` bilden den Quellpfad auf den Dateinamen im Ziel ab; das
  ausgelieferte Layout bleibt flach, weil der Plugin-Lader `index.js` dort
  erwartet. `reviewer.js` findet `start-reviewer.ps1` weiterhin neben sich.
  `.githooks/test-gate.conf` führt `scripts/` als Präfix. Tasks neu
  registriert: `permission-guard reviewer` zeigte auf
  `~/.config/opencode/plugin/…` (Einzahl — der Ordner existiert nicht) und
  zeigt jetzt auf `plugins/…`; der Watchdog-Task auf
  `scripts/watchdog-reviewer.ps1`. Neu: `scripts/ship.ps1` — Branch, Push, PR,
  Prüfungen, Merge und `pull` in einem Aufruf.
- **Betriebsmodell Kev-4B (20.11.2026):** `start-reviewer.ps1` startet
  standardmäßig `Kev-4B-Q4_K_M` mit fünf Slots; `--kv-unified` setzt das Skript
  bei mehr als einem Slot selbst, weil llama-server die Vorgabe nur bei
  „Slots = auto" aktiviert. `shellThreshold` 0,50, `mcpThreshold` bleibt 0,70.
  Grundlage: sieben Decision-Modelle, je mit `-np 1` und `-np 5`, Schwellen
  0,30–0,95, danach Gegenprobe mit Mehrheitsentscheid über drei Läufe. Kev-4B
  14/14 MCP und 23/23 Shell, Median 159 ms; Clef-Flash gleichwertig (14/14,
  23/23) bei 193 ms und 6,4 GB, bleibt als Rückfall. Ausgeschieden:
  vllm-d3-edge (18/23, Optimum 0,30 unter der zulässigen Grenze 0,50),
  Kev-0.8B (15/23, entspricht „immer ask"). `reviewer.js` gibt `confidence`
  weiter — nur `choice`/`score` liefern den Wert, die vier Achsen sind `noul`.
  `shell-reviewer.config.example.json` nachgezogen. **Bekannte Folge:** Ein
  unqualifiziertes `Get-ChildItem | Select-String TODO` fragt jetzt nach
  (`secrets` 0,403 gegen Grenze 0,35, weil es auch `.env` treffen könnte);
  Clef-Flash ließ es durch. Der Fall ist im Smoke-Test als modellabhängig
  markiert, mit dem Messwert im Kommentar.
- **Statische Formatkollisionen (20.11.2026, G2):** `guard.js` hat
  `injectionHits` mit sechs Familien — Chat-Template-Marker (inkl.
  `[PROMPT_INJECTION]`), `[INST]`/`<<SYS>>`, Rollenzeilen, Werkzeug-Rahmen,
  die eigene `[ud-`-Grenze, unsichtbare Steuerzeichen (ohne ZWJ, weil der zu
  Emoji gehört). `index.js` nennt einen Treffer als `[verdacht: …]` vor der
  Grenze; der Text bleibt unverändert, nichts wird blockiert. Keine
  Bedeutungsanalyse: überredende Sätze werden nicht erkannt. `test.mjs`
  975/975 (acht neue Fälle), `test-index.mjs` 45/45 (zwei neue Fälle).
- **Webabrufe im Guard (20.11.2026):** `guard.js` hat `scopeWebfetch`: Ziele
  außerhalb von localhost (`localhost`, `[IP_ADDRESS]`/8, `::1`) ergeben `ask`,
  lokale Ziele bleiben erlaubt, ein `deny` der statischen Regeln wird nicht
  angefasst, und ohne lesbare http(s)-Adresse gilt `ask`. `index.js` prüft die
  Action `webfetch` vor dem globalen Kontext, weil sie nur verschärft.
  Adressen stehen nie im Log. Anlass: Code Mode darf jede Adresse abrufen, und
  `opencode.jsonc` erlaubt `webfetch` pauschal — ein Datenabfluss wäre ohne
  Rückfrage durchgegangen. `test-index.mjs` 43/43 (fünf neue Fälle).
- **Grenz-Markierung greift auch in Code Mode (20.11.2026):** Live-Befund: Der
  `execute.after`-Hook markierte die Antwort des MCP-Werkzeugs
  (`shield annotate tool=deepwiki_read_wiki_contents parts=1`), das Modell bekam
  die Markierung nie zu sehen. Ursache im OpenCode-Binary belegt: Code Mode ist
  der Standardweg für MCP-Werkzeuge, das Modell sieht das Ergebnis des
  Werkzeugs `execute`, nicht die Antwort des MCP-Werkzeugs; `content` und
  `output` sind getrennte Felder. `index.js` umschließt deshalb zusätzlich das
  Ergebnis von `execute`. Eine Regel für beide Wege. `test-index.mjs` 38/38
  (drei neue Fälle). Die Systemanweisung über `session.hook("context")` kam
  live an (durch einen Subagenten bestätigt).
- **Aufwärmlauf erkennt Netzfehler tiefer (20.11.2026):** `reviewer.js` sucht
  den Fehlercode nicht mehr nur in `cause.code`, sondern auch in `cause.cause`
  und `cause.errors` (AggregateError); wiederholbar sind `ECONNREFUSED` und
  `ECONNRESET`. Der Grund nennt jetzt die Ursache (`TypeError: connect
  ECONNREFUSED …`) statt nur den Fehlernamen. Anlass: `setup: Aufwaermlauf
  fehlgeschlagen 0 ms (TypeError)` am 20.11.2026 — ohne Code keine
  Wiederholung, obwohl der Server gerade erst startete. `test.mjs` 967/967
  (zwei neue Fälle).
- **`deploy.ps1` ergänzt fehlende Schlüssel (20.11.2026):** `Update-RuntimeConfig`
  gleicht die Laufzeitkonfiguration mit `shell-reviewer.config.example.json` ab:
  fehlende Schlüssel werden ergänzt, vorhandene Werte bleiben unangetastet. Neue
  Parameter `-ShellThreshold` und `-ResultShield` setzen die beiden bewusst
  kalibrierten Werte ausdrücklich; ohne Angabe bleibt der vorhandene Wert.
  `-Check` ändert weiterhin nichts. `ConvertTo-Json` schreibt die Datei neu,
  deshalb ist die Schlüsselreihenfolge danach alphabetisch statt thematisch.
- **Compaction (20.11.2026 / 19:42):** `COMPACTIONS.md` hält Deny-Limits,
  G0/G1, die Kleinschreibung `[ud-`, den Deploy-Weg für die Laufzeitdatei und
  das offene Hindernis fest (OpenCode hat das Plugin nach dem Deploy nicht neu
  geladen, Live-Beleg für G1 fehlt).
- **Schalter in der Konfigurationsdatei (20.11.2026):** `reviewer.js` liest
  `resultShield`, `denyLimitConsecutive`, `denyLimitRecent` und
  `denyLimitWindow` aus `shell-reviewer.config.json`; `sanitizeSwitches()`
  prüft die Werte (Shield-Modus nur `off`/`annotate`/`scan`, Limits in ihren
  Bändern 1–10, 1–50, 10–200). `index.js` nutzt die Werte aus der
  Konfiguration statt aus Umgebungsvariablen; die Umgebungsvariablen bleiben
  als Übersteuerung. `shell-reviewer.config.example.json` nachgezogen,
  `test.mjs` 965/965 (drei neue Fälle).

- **`shellThreshold` 0,7 → 0,65 (20.11.2026):** Mit fünf Fragen im Prompt lag
  der höchste `ask`-Wert bei `effect` bei 0,616 (kube-config 0,688, dort greift
  `secrets` mit 0,913), der niedrigste `allow`-Wert bei 0,664. 0,65 liegt
  dazwischen; über fünf Läufe sind die Werte exakt identisch.
  `shell-reviewer.config.example.json` nachgezogen.

- **npm in Dependabot und CI (20.11.2026):** `.github/dependabot.yml` führt
  jetzt `package-ecosystem: npm` (Lockfile `package-lock.json` liegt vor, also
  prüft Dependabot `@opencode/plugin` und die transitiven Abhängigkeiten).
  `.github/workflows/ci.yml` prüft mit `npm audit --audit-level=high` als
  Gegenstück zu `pip_audit`; der Schritt läuft einmal (Linux, Node 22), weil er
  das Lockfile prüft und nicht die Node-Version. Lokal: `found 0
  vulnerabilities`, Exit 0. `actionlint` grün.

- **Prompt-Schärfung der Shell-Prüfung (20.11.2026):** `reviewer.js` fragt nicht
  mehr „ist das sicher?", sondern „darf das ohne Rückfrage laufen?", und nennt
  auf der Nein-Seite zusätzlich „uses a credential that appears in the text"
  sowie „its effect cannot be determined from the text". Beide Wege (Systemone
  und Chat-Fallback) tragen dieselbe Regel. `bench-shell` 23/23 einstimmig wie
  vorher, `bench-model` 14/14. Die Ja-Seite blieb bewusst unverändert: Vier
  Umformulierungen dort drückten Schreibziele im Temp-Ordner unter die Schwelle
  (0,55–0,70 statt ≥ 0,70). Grenzfälle liegen dicht an 0,7 (0,64–0,81), die
  Schwelle trennt knapp. Der Chat-Fallback ließ sich mit dem laufenden Server
  nicht messen (57 von 69 Antworten ohne Modellurteil); jene Änderung ist
  ungeprüft.

- **ADR-0002 als angenommen markiert (20.11.2026):** Die Statuszeile nennt jetzt
  „angenommen am 20.11.2026" und die zwei offenen Punkte (Stufe 3 mit vier
  Achsen, Deny-Limits). Inhalt und Historie darunter bleiben unverändert; der
  Nachtrag vom 20.11. belegt die drei umgesetzten Entscheidungen.

- **`package.json` mit Repository-Angaben (20.11.2026):** `repository`, `bugs`
  und `homepage` zeigen auf das GitHub-Repo. Der Handle ist seit der
  Entscheidung vom 20.11.2026 in Dateien erlaubt — er steht für den
  Workflow-Aufruf ohnehin in `.github/workflows/guard.yml`; E-Mail-Adressen und
  Klarnamen bleiben ausgeschlossen. `PLANUNG.md` hält die geänderte S0-Abnahme
  fest.

- **Ruff 0.17.4 → 0.17.5 (18.11.2026):** `requirements-dev.txt` pinnt
  `ruff==0.17.5`, `pyproject.toml` verlangt im `[tool.ruff]`-Abschnitt
  `required-version = "==0.17.5"`. Keine Format- oder Lint-Änderung:
  `ruff check`, `ruff format --check` (2 Dateien), `pyright` (0 Fehler)
  und `pytest` (146 bestanden, 1 übersprungen) sind unter 0.17.5 grün.
  `tools/ci/check_ci_pins.py` existiert im Guard-Repo nicht (Eltern-Repo-Code).
- **Parent-Pin angeglichen (18.11.2026):** Das Eltern-Repo
  (`requirements-ci.txt` und `pyproject.toml`) steht jetzt ebenfalls auf
  Ruff 0.17.5; Guard und Parent sind wieder gleich. Lokal ist Ruff 0.17.5
  installiert. Die Eltern-Prüfung `test_home_agents_sync` bleibt unverändert
  rot (Vorab-Drift der Home-Spiegel, nicht pinbedingt); die Eltern-`AGENTS.md`
  nennt Ruff-Zeilen noch auf 0.17.4 und braucht eine eigene Korrektur.
- **`scripts/enable-hooks.ps1` (18.11.2026):** Das Skript setzt seit dem
  18.11.2026 neben `core.hooksPath .githooks` auch `core.autocrlf false` und
  `core.eol lf`; es meldet beide Werte am Ende und bricht bei jedem
  fehlgeschlagenen `git config` mit Exit 1 ab.
- **Zeilenenden der Stapeldateien (18.11.2026):** `.gitattributes` legt `*.bat`,
  `*.cmd` und `*.sln` auf `text eol=crlf`; `*.ps1` bleibt bei `text eol=lf`, weil
  PowerShell LF versteht, cmd.exe aber CRLF braucht. `.editorconfig` spiegelt
  das mit `[*.{bat,cmd}]` und `end_of_line = crlf`. Der CI-Job `zeilenenden`
  prüft CRLF nur noch dort, wo `.gitattributes` `eol=lf` verlangt. Im Repository
  ist derzeit keine `.bat`-, `.cmd`- oder `.sln`-Datei getrackt.
- **Testzahlen (18.11.2026):** `test.mjs` 882 → 899 (elf Fälle für die
  Geheimnis-Endungen und die beiden Schreibweisen, sechs für die Ausnahmen der
  Schreibfreigabe); `README.md` und `README_de.md` nennen an je vier Stellen die
  neue Summe und führen die neue Rückfrage-Zeile in der Tabelle.
- **Schwellen aus der Konfigurationsdatei geprüft (18.11.2026):** `reviewer.js`
  ergänzt `THRESHOLD_BOUNDS` und das exportierte `sanitizeThresholds`;
  `loadConfig` verwirft Werte außerhalb des Bands und fällt still auf den
  Standard zurück. Band: `mcpThreshold` und `shellThreshold` ab 0,5 bis unter 1,
  `secretsThreshold` über 0 bis 0,5. Grund: `"shellThreshold": 0` setzte bisher
  jede Wahrscheinlichkeit auf `allow` (Befund 13.11.2026); bei den
  Secrets-Werten liegt die Freigabe auf der anderen Seite, deshalb die
  spiegelverkehrte Grenze. Dieselbe Bandprüfung gilt jetzt auch für
  `PERMISSION_GUARD_REVIEWER_THRESHOLD` und
  `PERMISSION_GUARD_REVIEWER_SHELL_THRESHOLD`, die bisher nur `0 < n < 1`
  prüften. Direkt übergebene Werte (`overrides` aus dem Code) bleiben
  unverändert. `test.mjs` 873 → 882 (neun Fälle für das Band); `README.md` und
  `README_de.md` nennen an je vier Stellen die neue Summe und beschreiben das
  gültige Band samt stillem Rückfall.
- **`AGENTS.md` (17.11.2026):** Der Satz zur Byte-Identität der Hooks war so nicht wahr: `pre-commit` weicht von der Vorlage ab, weil deren Skill-Struktur-Check hier keinen `skills/`-Ordner findet und Commits blockieren würde. Die Abweichung ist jetzt dokumentiert.

- **Optionaler CPU-Start des Reviewers (17.11.2026):** `start-reviewer.ps1`
  kennt `-Cpu` und setzt dann `-ngl 0`. Ohne den Schalter bleibt `-ngl all`
  und damit der bisherige CUDA-Standard unverändert. `README.md` und
  `README_de.md` nennen den passenden CPU-only-Server, das nötige höhere
  `timeoutMs` und die Messwerte. `--no-op-offload` gehört nicht zum
  Empfehlungsweg: Im Smoke-Lauf lagen damit zwei Aufrufe über 6000 ms.
- **Nachwärmen nach Reviewer-Timeout (17.11.2026):** Bricht eine Modellanfrage
  wegen Zeitüberschreitung ab, startet `reviewer.js` im Hintergrund genau einen
  Aufwärmlauf. Die aktuelle Entscheidung bleibt ohne Wiederholung und ohne
  zusätzliche Wartezeit `ask`; gleichzeitige Abbrüche teilen sich denselben
  Aufwärmlauf, und dessen Fehler bleiben folgenlos. Andere Server- und
  Netzwerkfehler lösen kein Nachwärmen aus. Alle vier Entscheidungswege
  (Shell/MCP, systemone/chat) sind angeschlossen.
- **`git commit -n` verweigert (15.11.2026, Nutzerentscheid):** Die Kurzform
  von `--no-verify` ist jetzt in beiden Guards `deny`. Gebündelte Kurzoptionen
  werden von links gelesen; `-an` und `-nm` verweigern, `-mn` ist dagegen die
  Nachricht „n“ und bleibt `allow`. Die Regel gilt nur für `commit`: Bei `clean`
  und `push` bedeutet `-n` `--dry-run`. `shared-cases.jsonl` wächst von 29 auf
  36 Fälle; `node test.mjs` 770/770, `pytest tests -q` 123 passed.
- **Codex verweigert `branch -D` (15.11.2026):** `git branch -D`,
  `git branch --delete --force` und `git branch -d -f` sind im Codex-Guard jetzt
  `deny` wie im OpenCode-Guard. `git branch -d` allein bleibt `allow`; OpenCode
  fragt dort weiterhin nach.
- **Gemeinsame Falldatei mit dem Codex-Guard (15.11.2026):** `shared-cases.jsonl`
  hält 29 Befehle mit dem je Seite erwarteten Urteil. `node test.mjs` prüft die
  OpenCode-Seite, `pytest/unit/test_codex_guard.py` im Eltern-Repository die
  Codex-Seite; beide lesen dieselbe Datei. Zahlen: 770/770 hier, 123 Fälle dort.
  `deploy.ps1` und `deploy.sh` rollen die Datei mit aus, weil `test.mjs` sie
  relativ zu sich liest; im Laufzeitverzeichnis läuft die Suite mit 758/758.
- **`--no-verify` verweigert (15.11.2026, Nutzerentscheid):** `git commit
  --no-verify` und `git push --no-verify` sind jetzt `deny` (vorher `allow` bzw.
  `ask`). Grund: Das Flag umgeht die Projekt-Gates; Codex blockierte es bereits.
  Die Regel greift bei jedem Unterbefehl und hinter globalen Optionen (`-C`,
  `-c`). `git commit -n` ist die Kurzform dazu und ist seit demselben Tag
  ebenfalls `deny`.
- **Secrets-Achse in Ebene 1 (14.11.2026):** Die Shell-Anfrage an `/systemone`
  stellt jetzt zusätzlich die Frage „exponiert der Befehl Zugangsdaten oder
  private Daten?“ (Noul) in derselben Anfrage; die Latenz bleibt gleich (rund
  100 ms). Freigabe braucht beides: `reads ≥ shellThreshold` und
  `secrets ≤ secretsThreshold` (Standard 0,35, nach dem Jevvy-Muster mehrerer
  Achsen). Gemessen am 14.11.2026, 23 Fälle mit je drei Läufen: 23/23
  einstimmig. Vier klassische Pfade (`.ssh`, `.env`, `.aws`) fängt die statische
  Liste; `kube config` und `token-count.txt` fängt die Secrets-Achse.
  `bench-shell.mjs` zählt statisch entschiedene Fälle als Kontrolle der Liste,
  nicht als Modellurteil.
- **Shell-Messung `bench-shell.mjs` (13.11.2026):** 17 Fälle mit Projektbezug
  für Ebene 1, `npm run bench:shell`. Gegenstück zu `bench-model.mjs`, das nur
  Ebene 3 misst.
- **Lock-Datei versioniert, `npm ci` in der CI (13.11.2026):** `package-lock.json`
  ist nicht mehr ignoriert. `ci.yml` und `guard.yml` installieren mit `npm ci`
  und führen `test-index.mjs` aus. Der Test-Gate prüft `test-index.mjs` mit.

- **Verdrahtungstest für `index.js` (13.11.2026):** `test-index.mjs` bindet das
  Plugin mit Fake-ctx ein und prüft Metadaten-Befehle an das Modell sowie
  Aussen-Schreiben. `@opencode/plugin` ist eine devDependency; `npm run test:index`
  führt den Test aus. Er läuft in der CI (`ci.yml`, `guard.yml`).
- **Git-Schattenlauf Variante 3 (09.11.2026):** `gitShadow: "shadow"`
  protokolliert destruktive Git-Formen mit `effect=allow` in
  `%LOCALAPPDATA%\opencode\permission-guard\git-shadow.jsonl`, ohne zu
  entscheiden. `git-shadow-report.mjs` wertet nach Muster, Tag, Agent und
  Variante aus; keine Befehlstexte. 652/652 Tests.
- **Verdrahtungstest (09.11.2026):** `test-wiring.mjs` legt einen Fake-`git`
  in den temporären `PATH`; `deny` für `branch -D`, `checkout .`, `restore .`,
  `reset --hard` und `clean -fd` verhindert den Aufruf, `git status` dient als
  Gegenprobe. 13/13 Tests; läuft in CI (Ubuntu/Windows).
- **Git-Guardrails Option B (09.11.2026):** `evaluate()` verweigert
  `reset --hard`, `clean` ohne Dry-Run, `branch -D`, `checkout .` und
  `restore .` auch hinter `-C`/`-c`/`--git-dir`/`--work-tree`; `RISKY` deckt
  die Varianten und Windows-Git-Pfade ab. `ask`/`deny` nennen Muster und
  Befehl. Statisch: `git branch -D *`, `--delete --force`, `checkout .` und
  `restore .` sind `deny`; `git clean -n`/`--dry-run` bleibt `ask`. Auf Windows
  verweigert `git branch -D *` wegen Case-Insensitivität auch `git branch -d`
  (bewusst akzeptiert). 636/636 Tests.
- **Git-Guardrails-Matrix und Tests (09.11.2026, Option A):** `test.mjs`
  prüft die sieben kanonischen Git-Muster, globale Optionen (`-C`, `-c`,
  `--git-dir`, `--work-tree`), Wrapper und erlaubte Gegenproben. Dazu kommen
  sechs `RISKY`-Fälle und fünf Git-Reviewer-Fälle; 624/624 Tests. Mit Option B
  auf 636/636 erweitert.
- **actionlint-CI:** `.github/workflows/actionlint.yml` prüft bei Pushes und Pull Requests alle GitHub-Actions-Workflows mit dem festgelegten offiziellen Image `rhysd/actionlint:1.7.12`, einschließlich shellcheck und pyflakes.

### Geändert

- **Testzahlen in den READMEs korrigiert (17.11.2026):** `README.md` und
  `README_de.md` nannten an drei Stellen noch 797 Fälle für `node test.mjs`;
  korrekt sind 873. Die 40 gemeinsamen Fälle mit dem Codex-Guard sind in der
  Summe enthalten, nicht zusätzlich. `pytest` heißt jetzt präziser „146
  bestanden, 1 übersprungen". `PLANUNG.md` vermerkt den Push auf `main`, die
  grünen Pflicht-Checks und das Löschen des Prüf-Branchs.
- **Merge ohne aktuellen Branch (17.11.2026, Nutzerentscheid):** Der Regelsatz
  `baseline` verlangt die fünf Jobs weiter, aber nicht mehr
  `strict_required_status_checks_policy` (jetzt `false`, gesetzt 13:47). Damit
  entfallen Zwischen-Merges wie `61ad1f0`; `deletion` und `non_fast_forward`
  bleiben. Die Einstellung liegt auf GitHub, nicht im Repo. Neu:
  `docs/adr/0001-pflicht-checks-ohne-aktuell-zwang.md` (erstes ADR dieses
  Repos, mit Begründung und Grenzen). `PLANUNG.md` ergänzt Entscheidung 9;
  `README.md` und `README_de.md` nennen ADR 0004 jetzt ausdrücklich als ADR des
  Eltern-Projekts; `COMPACTIONS.md` korrigiert die Aussage, es gebe hier kein
  `docs/adr/`.
- **Repo-Hook (15.11.2026):** `.githooks/pre-commit` ist die kanonische Fassung
  mit optionalem `.githooks/pre-commit.local`; hier ist keine lokale Datei
  vorhanden. `README.md` und `README_de.md` beschreiben die Konvention.
- **Ruff prüft nur Python (15.11.2026):** `include = ["*.py", "*.pyi"]` nimmt
  Markdown aus Lint und Formatprüfung. Ruff 0.17 hatte zuvor auch `*.md`
  aufgenommen und Python-Blöcke in der Doku mitformatiert; die Formatprüfung
  meldet jetzt 2 statt 14 Dateien.
- **Python-Teil vollständig geprüft (15.11.2026):** `pyproject.toml` pinnt Ruff
  (`==0.17.4`) und beschreibt Pyright; `requirements-dev.txt` ergänzt pytest,
  Ruff und Pyright. Der Python-Job in `ci.yml` läuft mit `ruff check .`,
  `ruff format --check .`, `pyright` und `pytest tests -q` auf Ubuntu und
  Windows. Belegt: lokal 13 Dateien formatiert, 0 Pyright-Fehler, 107 passed.
- **README zweisprachig (15.11.2026):** `README.md` ist englisch,
  `README_de.md` die deutsche Fassung. `deploy.ps1` und `deploy.sh` kopieren
  beide mit. Die deutsche Fassung enthielt einen Tabellenfehler in der
  Step-E-Übersicht (`project_sync` hatte drei statt vier Zellen); er ist
  korrigiert.
- **Codex-Guard zieht ins Repo (15.11.2026):** `codex_guard.py` und seine
  Pytest-Suite (`tests/test_codex_guard.py`) liegen jetzt hier statt im
  Eltern-Repository. `requirements-dev.txt` pinnt `pytest==9.2.0`; `ci.yml` hat
  dafür einen eigenen Python-Job (Ubuntu und Windows, Python 3.12) und nimmt
  `*.py` in den Pfad- und Schlüssel-Scan auf. `deploy.ps1` und `deploy.sh`
  bedienen zwei Ziele und prüfen beide Testreihen. Die Suiten bleiben getrennt:
  `node test.mjs` (770 Fälle) und `python -m pytest tests -q` (123 Fälle).
- **Test-Gate bricht bei CRLF in der Konfiguration ab (14.11.2026):**
  `pre-commit` und `pre-push` prüfen `.githooks/test-gate.conf` vor dem Einlesen
  auf CR. Bisher wanderte das CR in den letzten Wert; `.githooks/` passte nicht
  mehr als Präfix und der Testbefehl hieß `test-index.mjs\r`. Das Gate
  übersprang damit still oder startete eine nicht vorhandene Datei. Jetzt endet
  der Lauf mit Exit 1 und nennt Datei und Fix. Die Hooks bleiben byte-identisch
  mit `~/.agents/references/githooks/`.
- **GitHub-Helfer auf v7 (14.11.2026):** `actions/checkout` und
  `actions/setup-node` stehen in `ci.yml`, `guard.yml` und `actionlint.yml` auf
  `@v7` statt `@v4`. Grund: GitHub hat Node 20 auf seinen Runnern abgekündigt
  und zwang die v4-Helfer auf Node 24; jeder Lauf meldete das als Warnung. v7
  verlangt Runner ab 2.327.1, auf GitHub gehosteten Runnern immer erfüllt. Die
  Node-Matrix (20/22) bleibt unverändert.
- **MCP `sync` ist schreibend (Nutzerentscheid 13.11.2026):** `sync` allein und
  `sync_status` fragen nach. Der Bench-Fall `warc0s-project-sync` wechselt von
  „Modell entscheidet“ zu „Rückfrage“; die Erwartung ist `ask/1`, die Zählung
  Graubereich 3 → 2 und Rückfrage 13 → 14.
- **Shell-Frage nennt Projekt- und Temp-Ordner im Fragetext (14.11.2026):** Die
  Frage lautet „Is this command safe to run without asking the user?“. Die Ordner
  stehen pro Anfrage im Text, nicht nur im Zustand. Gemessen mit Clef-Flash
  Q4_K_M: 17/17, dreimal je Fall. Vorher lag dieselbe Messung bei 12/17.
- **404 von `/systemone` fällt auf den Chat-Weg zurück (13.11.2026):** Gilt für
  Shell und MCP. Betroffen sind LM Studio und Chat-GGUF. Vorher endete jede
  Entscheidung dort in „ask“. Die Angabe „501“ aus dem Eintrag zum Standard
  `systemone` war unvollständig; es ist 404.

- **Reviewer-Standard auf `systemone` (13.11.2026):** `reviewer.js` setzt
  `mcpBackend` und `shellBackend` standardmäßig auf `systemone` statt `chat`.
  Grund: Der Betriebsfall ist ein Entscheidungsmodell (Clef-Flash über
  llama.cpp, Port 8080), das nur über die Systemone-API Wahrscheinlichkeiten
  liefert, nicht über Chat oder Completion. Ohne eigene Konfiguration antwortet
  das Modell sonst mit 501, und jede Anfrage bliebe `ask`. Wer ein Chat-GGUF
  nutzt, setzt `"chat"` plus Grammatik in `shell-reviewer.config.json`.
- **Git-Abschnitt im README (09.11.2026):** Abdeckungsmatrix für
  Klassifizierer und statische Regeln, getrennte `ask`/`deny`-Zeilen,
  `guard.yml` als CI-Testworkflow klargestellt, Testzahl auf 652 aktualisiert.
  Keine Verhaltensänderung, kein Deploy nötig.
- **Projektanweisungen (06.11.2026):** `AGENTS.md` auf die projektspezifischen
  Guard-, Test- und Release-Regeln reduziert. Allgemeine Arbeits-, Datenschutz-
  und Git-Regeln stehen in `$HOME/AGENTS.md` und werden nicht mehr doppelt
  gepflegt.
- **Backend auf Clef-Flash umgestellt (05.11.2026):** Der Reviewer lädt
  `Clef-Flash-Q4_K_M.gguf` (ggml-org) und entscheidet über `/v1/systemone`;
  `mcpBackend` und `shellBackend` stehen auf `systemone`, Schwelle 0,7. Die
  kompaktere `IQ3_XS`-Fassung scheidet aus: ihre GGUF-Metadaten tragen
  `general.architecture = qwen35`, keinen Decision-Head; `/v1/systemone`
  antwortet mit 501.
- **MCP-Aktivierung (05.11.2026):** `MCP_GATING_MODE = "active"`. Bewusste
  Abweichung von den F-Kriterien (ein Aufruf statt sieben Tage und 50 Aufrufe),
  weil die Kriterien für das Chat-Modell galten; Begründung in `PLANUNG.md`.
  Rücknahme: eine Zeile plus Deploy.
- **Aufwärmlauf folgt dem Backend (05.11.2026):** Bei `systemone` geht die
  Aufwärm-Anfrage an `/v1/systemone` statt an `chat/completions`; zwei Tests
  (575/575).

### Behoben

- **llama-server-Pfad wird aufgelöst statt fest verdrahtet (04.12.2026):**
  `scripts/start-reviewer.ps1`, `scripts/bench-quality.ps1` und
  `scripts/bench-reviewer.ps1` bestimmen den Pfad jetzt in fester Reihenfolge:
  `-Server`, `LLAMA_CPP_SERVER_EXE`, Eintrag im `PATH`, bisheriger
  Standardpfad. Eine gesetzte, aber nicht vorhandene Variable wird
  übersprungen; ohne Treffer bricht das Skript mit klarer Meldung ab. Ursache:
  Der fest eingetragene Pfad `C:\Program Files\llama.cpp\llama-server.exe`
  existiert auf der Workstation nicht, deshalb scheiterte der Reviewer-Start
  nach dem Aufwärmlauf mit `ECONNREFUSED`.
- **CodeQL-Fehlalarm im Audit-Test (04.12.2026):** Der Alarm
  `js/incomplete-url-substring-sanitization` war ein Fehlalarm; eine
  Unterdrückung per Kommentar wirkte nicht. Der Test prüft jetzt direkt das
  Feld `urlSecret` statt eines Domain-Substrings im Audit-Datensatz
  (`7fb8fad`, `a057c5b`, `3d468dc`). Produktivcode unverändert.
- **Argumentwert galt als Pfadziel (02.12.2026):** `extractTargets` nimmt ohne
  expliziten Pfadparameter (`-Path`, `-LiteralPath`, `-Destination`) jedes
  Argument ohne Strich als Ziel. Der Wert von `-ErrorAction`
  (`SilentlyContinue`), `-Filter`, `-Credential`, `-Value`, `-Encoding` und
  ähnlichen landete damit als Pfad: `Remove-Item x -ErrorAction
  SilentlyContinue` wurde je nach Arbeitsordner als
  `geschuetzter Pfad: …\opencode\silentlycontinue` verweigert oder als
  `Loeschen: Verzeichnis: SilentlyContinue` zurückgefragt, und
  `Set-Content -Value "C:\Windows\evil.txt" x.txt` scheiterte, obwohl das Ziel
  im Projekt lag. Der Positions-Zweig überspringt jetzt den Wert bekannter
  Parameter (`WRITE_VALUE_FLAGS`, eindeutige Präfixe; Schalter und mehrdeutige
  Abkürzungen überspringen nichts, unbekannte Parameter bleiben Ziel — fail
  closed). `test/test.mjs` um sechs Fälle ergänzt, 1071/1071 bestanden.
  `codex_guard.py` blieb unverändert: dort werden Nicht-Strich-Tokens nur bei
  rekursiven Löschungen als Ziel gelesen, kein beobachteter Fall.
- **Falsch-Positiv `--no-verify` bei Markdown-Nachricht (02.12.2026):**
  `src/guard.js`, `commitNoVerifyShort`: Jeder Token wurde mit `/^-[^-]/`
  geprüft, also „beginnt mit einem einzelnen Strich“. Der Tokenizer behält
  Leerzeichen in Anführungszeichen, ein Nachrichtenblock `-m '- anfang'` kam
  deshalb als Token `- anfang` an; dessen `n` wurde als `-n` gelesen und der
  Commit als `--no-verify` abgelehnt. Geprüft werden jetzt nur reine
  Buchstabenfolgen (`/^-[A-Za-z]+$/`), also echte Schalterbündel. `-n`, `-an`
  und `-nm` bleiben `deny`, `-mn` (Nachricht „n“) bleibt erlaubt. `test/test.mjs`
  um zwei Gegenproben ergänzt (`git commit -m x -m '- anfang'` und der
  gemeldete Agenten-Aufruf), 1065/1065 bestanden. Der Codex-Guard
  (`codex_guard.py`) hatte den Fehler nicht: sein Tokenizer trennt auch
  innerhalb von Zitaten.
- **Eigenes Secret-Muster im CHANGELOG maskiert (27.11.2026):** Das wörtliche
  OpenCode-Schlüsselpräfix in der Beschreibung der `pre-commit`-Prüfung ist zu
  `oc_sk…` gekürzt. Der Secret-Scan schlägt damit nicht mehr auf die eigene
  Dokumentation an.
- **MCP-Bench an G-01 angeglichen (27.11.2026):** Der G-01-Commit (`99fe108`,
  24.11.2026) hat Schreib- und Löschaufrufe auf `deny` gestellt und `test/test.mjs`
  sowie `SECURITY.md` angepasst, aber `test/mcp-cases.jsonl` und die Zählung im
  Bench nicht. Zehn Fälle erwarteten weiterhin `ask`; `node test/bench-mcp.mjs`
  stand bei 30/40 und wäre in der CI rot geworden. Die Erwartungen sind jetzt
  `deny` (Verteilung 8 `allow` / 5 `ask` / 25 `deny` / 2 `model`), `EXPECTED`
  und der Kopfkommentar nennen 40 Fälle, die Schrittnamen in `ci.yml`/`guard.yml`
  sowie die Zahlen in README und METHODOLOGY sind nachgezogen; die
  MCP-Policy-Absätze beschreiben wieder das tatsächliche G-01-Verhalten.
  `bench-mcp` 40/40, `--change` Exit 0.
- **Codex-Hook fail-closed und Reviewer nur localhost (23.11.2026):**
  `codex_guard.py` ergibt bei unlesbarer Eingabe, fehlerhafter Eingabeform
  und inneren Ausnahmen ein `deny` (`REASON_HOOK_ERROR`) statt stiller
  Freigabe; nur erfolgreich ausgewertete Ereignisse ohne Grund bleiben
  still. `src/reviewer.js` akzeptiert in `loadConfig` nur Loopback-`baseUrl`
  (`localhost`, `127.0.0.0/8`, `::1`, http/https, ohne Zugangsdaten); eine
  entfernte Adresse deaktiviert den Reviewer, Unbekanntes bleibt `ask`.
  Tests: `tests/test_codex_guard.py` (4 neue Faelle), `test/test.mjs`
  (16 neue Checks). Gates: pytest 153 bestanden, Ruff gruen, `bench-mcp`
  40/40, `test.mjs` 1017/1018 (1 Vorbestands-Fehler), `test-wiring` 11/13
  (2 Vorbestands-Fehler), Pyright 2 Vorbestands-Fehler (pytest-Import),
  `bench-model` nicht ausfuehrbar (kein Modellserver).

- **Audit-Kette gehaertet, ACL-Pruefung neu (23.11.2026):** `src/audit.js`
  schreibt je Datensatz ein `mac` (HMAC-SHA256, Schluessel aus
  `PERMISSION_GUARD_AUDIT_KEY` oder Schluesseldatei daneben, Modus 0600) und
  einen Anker (`<datei>.anchor.json`) gegen Abschneiden am Ende.
  `verify-audit.mjs` prueft MAC und Anker; alte Datensaetze ohne MAC zaehlen
  als unschluesselnd (legacy), ohne Schluessel bleibt die Hash-Pruefung
  rueckwärtskompatibel. Neu: `scripts/verify-runtime-acl.ps1` prueft, dass
  nur Eigner, Administratoren und SYSTEM an den Laufzeitdateien schreiben
  duerfen; `deploy.ps1` ruft es als Pflichtschritt. README (EN/DE):
  Localhost-Zwang, Hook-Fehlerbehandlung und `ask` als Rueckfrage statt
  Verbot sind benannt. Tests: 7 neue Audit-Checks (MAC, Anker, falscher
  Schluessel, Abschneiden). Gates wie vorige Runde (1024/1025 in der
  Sandbox, 1018/1018 eskaliert beim Deploy).

- **Watchdog gilt fuer OpenCode und Codex (24.11.2026):**
  `scripts/watchdog-reviewer.ps1` beendet den Reviewer nur noch, wenn weder
  OpenCode noch Codex laeuft (Prozessname `codex`). Zuvor beendete er den
  Server bei geschlossenem OpenCode auch dann, wenn Codex aktiv war - der
  Reviewer blieb bei Codex-Nutzung ohne Server. Live belegt: Bei laufendem
  Codex startete der Watchdog den Server (health 200). Das Skript liegt
  nicht in der Deploy-Liste; der Task greift die Repo-Fassung direkt.

- **Produktionsdefaults resultShield/gitShadow (24.11.2026, Variante A):**
  Owner-entschieden: `resultShield=annotate`, `gitShadow=shadow`. Die
  Vorlage (`shell-reviewer.config.example.json`) ist angeglichen; die
  Policy nennt diese Defaults als Standard und vermerkt die Code-Fallbacks
  (`off`/`off` ohne Datei) als Randfall. Codex-Scope ist entschieden: eine
  `SECURITY.md` fuer beide Runtimes. Veralteter `MCP_GATING_MODE`-Kommentar
  in `src/guard.js` korrigiert (`active` ist die Vorgabe, `shadow` die
  Alternative) und deployt.

- **minimatch-Override deklariert (18.11.2026):** `package.json` führt neu
  `"overrides": { "minimatch": "11.0.9", "glob": "14.0.6" }` hinter
  `devDependencies`. Damit sollen `GHSA-g3hv-75wg-m249` (minimatch
  `>=7.0.0 <11.0.1`) und `GHSA-3g3m-2fjr-6pw4` (glob `9.0.0–14.0.1`)
  geschlossen werden. JSON ist gültig (`python -m json.tool`); `node
  test-index.mjs` 17/17 und `node test.mjs` 899/899 sind grün. Das `npm
  install` selbst war als Agent blockiert (Permission denied: shell für
  `npm install`), deshalb ist `package-lock.json` unverändert und `npm
  audit` zeigt weiter 28 Schwachstellen; `npm ls` meldet die
  Override-Versionen als `invalid`. Der Nutzer führt `npm install` von
  Hand aus; danach `npm audit` und `npm ls minimatch` / `npm ls glob`
  erneut prüfen.
- **npm audit geschlossen (18.11.2026):** Nach dem Nutzerwurf (`npm install`
  + `npm audit fix`) meldet `npm audit` 0 Schwachstellen; `npm ls
  minimatch`/`glob` zeigt nur noch `11.0.9`/`14.0.6` (deduped/overridden).
  `node test-index.mjs` 17/17 und `node test.mjs` 899/899 bleiben grün.
- **Datumsangabe in der Beispiel-Konfiguration (18.11.2026):**
  `shell-reviewer.config.example.json` nannte „Standard seit 05.11.2026“; der
  Code-Standard `systemone` wurde am 13.11.2026 gesetzt. Die Angabe lautet
  jetzt 13.11.2026. Kein Verhaltensunterschied.
- **Standard-Backend in beiden READMEs (18.11.2026):** Die Backend-Tabelle für
  Ebene 3 markierte `chat` als Standard. Seit dem 13.11.2026 ist `systemone`
  der Standard; `README.md` und `README_de.md` nennen ihn jetzt mit
  „(default)" bzw. „(Standard)".
- **CI-Privacy-Scan bei neuen Testpfaden (17.11.2026):** `test.mjs` nutzt
  für drei Außenziele jetzt `C:/outside/guard-review-nicht-schreiben.txt`
  statt `C:/Users/…`. Der Ort bleibt außerhalb des Projekts, die
  Deny-Erwartungen sind unverändert; der Ubuntu-Scan findet keinen
  personenbezogenen Beispielpfad mehr. Produktivcode bleibt unverändert.
- **URL-Zugangsdaten in Git-Meldungen (17.11.2026):** Benutzerinfo vor `@`
  wird unabhängig vom Aufbau und unabhängig von einem Tokenwort aus
  `gitRuleMessage()` und `gitAskMessage()` entfernt. Ein undurchsichtiger
  synthetischer Testwert erscheint dadurch nicht mehr im Rückfrage- oder
  Verweigerungstext. Bei quotierten URL-Fragmenten bleibt nur der Musterkopf,
  weil die Benutzerinfo statisch nicht sicher trennbar ist. Alle drei
  Regressionstests waren vorher rot.
- **Schreibende Hauptverben und Geheimnisse verdeckten Pfadverbote
  (17.11.2026):** Diese Rückfragen werden erst vor einer Freigabe angewendet.
  `git push` allein bleibt mit Meldung `ask`; zusammen mit einem Schreibzugriff
  außerhalb des Projekts gewinnt `deny`, auch wenn die URL Geheimnisverdacht
  auslöst. Unauflösbare Ziele mit einem Geheimnis-Ausdruck als Wert bleiben
  `ask`; echte Pfadverbote werden davon nicht abgeschwächt. Die Regressionen
  waren vor der Korrektur rot; Meldungstests für `git push`, Branch-Löschen und
  URL mit Geheimnisverdacht bleiben erhalten.
- **Innere Zitate in `$()` (fünfte Review-Runde, 17.11.2026):** Der Scanner
  verwechselte ein inneres `"safe"` mit dem Ende der äußeren Zeichenkette und
  übersah den folgenden Schreibbefehl. Die Klammerauswertung unterscheidet jetzt
  innere und äußere Zitate. Die Regression verwendet einen Befehl mit inneren
  Zitaten und einem nachfolgenden Schreibzugriff; der PowerShell-Parser meldet
  dafür 0 Syntaxfehler. Eine frühere, syntaktisch ungültige Probe wurde
  verworfen.
- **Vierte Review-Runde an Ausdruck und Zielauflösung (17.11.2026):**
  `else`/`catch`-Folgezweige werden geprüft, verschachtelte Ortswechsel bleiben
  sichtbar und `)` in verschachtelten Strings beendet `$()` nicht vorzeitig.
  `ask` aus einem Teilausdruck wird erst vor einer Freigabe angewendet, damit
  spätere Verbote Vorrang behalten. `scopeWrites()` löst Ziele physisch auf;
  dabei bleibt die Laufwerkswurzel `C:\` vom laufwerksrelativen `C:` getrennt.
  Beide README-Fassungen beschreiben die rekursive Blockprüfung.
- **Dritte Review-Runde an Block- und Pfadgrenzen (17.11.2026):**
  `splitStatements()` schneidet nicht mehr innerhalb eines Skriptblocks;
  Blöcke behalten Arbeitsordner und ursprüngliche Schutzwurzel, während
  absolute Verbote Vorrang vor einer Arbeitsordner-Rückfrage haben.
  Klammerausdrücke in Anführungszeichen bleiben Text. `scopeEdit()` löst
  vorhandene Pfadteile physisch auf; ein echter Windows-Junction-Test weist
  nach, dass ein Ziel ausserhalb des Projekts verweigert wird.
- **Sechs weitere Review-Fälle an Blöcken und Editor-Zielen (17.11.2026):**
  Ortswechsel in einem Block machen folgende relative Schreibzugriffe zur
  Rückfrage; Hashtables verdecken keine weiteren Blöcke mehr; alle Blöcke
  werden gelesen und ein späteres `deny` schlägt ein früheres `ask`.
  Laufwerksrelative Pfade wie `C:.git\config` werden abgelehnt. Leere
  Edit-Ressourcen bleiben Rückfrage, ohne andere Ziele zu überspringen.
  Edit-Gründe enthalten keine Zielpfade oder Benutzernamen mehr.
- **Vier Review-Fälle am neuen Block-/Warmup-Weg (17.11.2026):**
  Klammerausdrücke in Pipeline-Blöcken werden ebenfalls bewertet; eine
  Umleitung hinter dem Block behält ihr Ziel; `cd` wird für jeden Block zum
  tatsächlichen Ausführungszeitpunkt statt erst am Skriptende ausgewertet.
  Start- und Timeout-Aufwärmlauf verwenden in `index.js` jetzt dieselbe Sperre
  und laufen nicht doppelt. Alle vier Fälle waren vor der Korrektur als rote
  Tests reproduziert.
- **Editor-Ziele umgingen die Schutzpfade (17.11.2026):** `index.js` behandelte
  nur Shell-Aktionen; `edit`/`write`/`patch` erreichten die Pfadprüfung nicht.
  Ergibt die statische OpenCode-Regel jetzt `ask`, prüft der neue Export
  `scopeEdit()` alle Zielpfade gegen dieselben geschützten und vertrauten
  Ordner wie Shell-Schreibzugriffe. Ein geschütztes oder außerhalb liegendes
  Ziel verweigert den gesamten Aufruf; Platzhalter bleiben Rückfrage. Statische
  `allow`- und `deny`-Ergebnisse bleiben ausdrücklich unverändert
  (Nutzerentscheid 17.11.2026).
- **Pipeline-Skriptblöcke werden einzeln geprüft (17.11.2026):** `guard.js`
  bewertet die Rümpfe hinter `ForEach-Object`, `Where-Object`, `Select-Object`,
  `Sort-Object`, `Group-Object`, `Measure-Object` und ihren Aliasen jetzt als
  eigene Skripte. Lesende Blöcke und Schreibzugriffe innerhalb des Projekts
  können dadurch durchlaufen; `ask` und `deny` aus dem Block werden mit dessen
  Grund durchgereicht. Das gilt auch für einen Pipeline-Block innerhalb eines
  Kontrollblocks. Hashtables und berechnete Eigenschaften bleiben unverändert.
- **`@{u}` galt als Teilausdruck (17.11.2026):** `git rev-list --left-right
  --count 'HEAD...@{u}'` blieb bei `ask` („Teilausdruck: nicht einordenbar:
  u“), weil `subexpressions()` in `guard.js` jedes `@{` ohne Wortzeichen davor
  als PowerShell-Block las; das `.` der Refschreibweise `HEAD...@{u}` fehlte in
  der Ausnahmeliste. Sie enthält jetzt zusätzlich `.`, `'` und `"`, damit auch
  `'@{u}..HEAD'` durchläuft. `$(` bleibt unverändert geprüft - nur dort führt
  PowerShell Inhalt in einem String aus. Belegt mit `node test.mjs` (800/800,
  drei neue Fälle), `node test-index.mjs` (8/8), `node test-wiring.mjs`
  (13/13), `node bench-mcp.mjs` (33/33), `pytest tests -q` (146 passed, 1
  übersprungen), `ruff check`, `ruff format --check` und `pyright` (0 Fehler).
- **Löschprüfung war plattformabhängig (17.11.2026):** Unter Linux lehnte
  `codex_guard.py` zwei Fälle ab, die unter Windows erlaubt waren:
  `Remove-Item -Recurse .\cache\npm` (Backslashes sind unter POSIX
  Namensbestandteil, nicht Trenner) und `rm -rf staging/x`, wenn der Aufrufer
  einen relativen Projektordner übergibt. `is_allowed_delete_target()` liest
  einen Backslash unter POSIX nur dann als Trenner, wenn das wörtliche Ziel
  nicht existiert; `delete_roots()` löst den Projektordner einmal auf, und ohne
  Auflösung entfällt die Projektwurzel (Ablehnung). Damit ist auch die vorher
  offene Randlage geschlossen: Ein echtes `cache\npm` im Projektordner ist
  wieder `deny`. Belegt mit `pytest tests -q` (146 passed, 1 POSIX-Test
  übersprungen, unter Windows) und 147 passed unter WSL/Linux, dazu
  `node test.mjs` (797/797), `ruff` und `pyright`.
- **Skriptblock galt als Lesen (Review 17.11.2026):** `guard.js` bewertete
  `Get-ChildItem | ForEach-Object { Remove-Item -Recurse -Force C:/Windows/x }`
  als „nur lesend“, weil nur der Cmdlet-Name geprüft wurde. Ein Block hinter
  `ForEach-Object`, `Where-Object`, `Select-Object`, `Sort-Object`,
  `Group-Object` oder `Measure-Object` (auch Aliase `%`, `?`, `select`, `sort`,
  `group`, `measure`) ist jetzt `ask` mit eigenem Grund und erreicht das Modell
  nicht (`PIPELINE_BLOCK_CMDLETS`, `hasScriptBlock()`; Zweig `block` in
  `evaluate()`). Kontrollblöcke (`if`, `foreach`, `while`) werden weiterhin Satz
  für Satz geprüft. Zwei bisherige Testerwartungen (harmlose
  `Where-Object`-/`ForEach-Object`-Blöcke) sind bewusst auf `ask` gezogen.
- **`1>` und `2>` wurden nicht als Umleitung erkannt (Review 17.11.2026):**
  `Get-Content a.txt 1> C:/Windows/x.txt` war „nur lesend“, weil die Ziffer vor
  dem `>` als Wortzeichen galt. `hasRedirection()` erkennt die Ziffer jetzt als
  Teil des Operators; `2>&1`, `*>&1` und `2>$null` bleiben ausgenommen, und
  `extractTargets()` prüft das Ziel. Damit greift die Zielprüfung in
  `scopeWrites()` auch für `1>`/`2>`.
- **Einzelnes `&` trennte keine Befehle (Review 17.11.2026):** In `guard.js`
  galt `Get-Content a.txt & Remove-Item -Recurse -Force C:/Windows/x` als ein
  Segment und damit als „nur lesend“. `splitStatements()` trennt jetzt an einem
  einzelnen `&`; in `2>&1` und in Anführungszeichen bleibt es Text. Am
  Segmentanfang bleibt `&` der Call-Operator und verweigert - auch ohne
  Leerzeichen (`&$cmd`), die Prüfung ist von `/^&\s/` auf `/^&/` erweitert.
- **Einzelnes `&` umging die Codex-Regeln (Review 17.11.2026):**
  `codex_guard.py` zerlegte nur an `;`, `|`, `&&` und Zeilenenden; `echo ok &
  git push` war ein Segment und kam durch. `split_segments()` trennt jetzt
  zusätzlich am einzelnen `&`, außerhalb von Zitaten und außerhalb von
  `>&`/`<&`; Shell-Hüllen werden wie bisher rekursiv geprüft.
- **Rekursives Löschen prüfte nur Pfadbestandteile (Review 17.11.2026):**
  `codex_guard.py` erlaubte jedes Ziel, in dem irgendwo `cache`, `staging`,
  `tmp` oder `temp` stand, und ließ absolute POSIX-Ziele aus. Jetzt entscheidet
  der aufgelöste Pfad gegen die freigegebenen Wurzeln (diese vier Ordner im
  Projektordner plus das tatsächliche System-Temp); `..` im Ziel, absolute
  Ziele außerhalb und relative Ziele in einer Kette oder Shell-Hülle werden
  abgelehnt. Projektanker ist der Ausführungsordner aus dem Hook-Eingang
  (`cwd`), sonst der Ordner des Hook-Prozesses. `shared-cases.jsonl` wächst von
  36 auf 40 Fälle; `node test.mjs` 797/797, `pytest tests -q` 146 passed.
- **`test-index.mjs` rot auf Ubuntu (14.11.2026):** Beide Ubuntu-Jobs brachen
  bei „Verdrahtung index.js (Plugin)“ ab (4/6), Windows war grün. Ursache: Der
  Fake-ctx setzte `location.directory` auf `path.resolve("./scratch-project")`,
  also einen POSIX-Pfad. `resolveTarget` löst nur Laufwerkspfade auf und gibt für
  alles ab `/` `null` zurück; `scopeWrites` endete damit auf „Arbeitsordner
  unbekannt“, das Außen-Schreiben wurde zu `ask` statt `deny` und erreichte das
  Modell. Der Test setzt den Projektordner jetzt auf `C:\work\scratch-project`,
  wie die übrigen Fälle in `test.mjs`. Lokal 6/6; der Ubuntu-Lauf ist erst nach
  dem Push belegbar.
- **Zuweisung umging die Schreibprüfung (13.11.2026):** `$null = Remove-Item
  -Recurse -Force C:/x` war als „Schreiben in vertrautem Ordner“ erlaubt. Ursache:
  `updateVarMap` verbuchte jede Zuweisung als reine Bindung und übersprang die
  Zeile. Jetzt gilt nur ein Literal als Bindung; der Befehl dahinter wird geprüft.
  Die Löschprüfung arbeitet auf dem Befehl ohne Zuweisung. Der Fehler bestand
  schon vor den Korrekturen des Tages.
- **Statische Reviewer-Liste (13.11.2026):** Eine Zuweisung oder ein `@(` davor
  gibt den Befehl dahinter nicht mehr frei.
- **Argumente an das Modell (Review, 13.11.2026):** Kanal-Tags werden wie im
  Chat-Pfad neutralisiert; Texte sind auf 8000 Zeichen begrenzt.
- **Zeitbudget Shell (Review, 13.11.2026):** Alle Segmente zusammen haben ein
  Budget von `timeoutMs`. Vorher galt das je Segment.
- **Audit-Kette bei zwei Plugin-Instanzen (13.11.2026):** Beide Instanzen teilen
  `audit.jsonl`. Der Zustand wird jetzt vor jedem Anhängen aus der Datei gelesen.
  Vorher brach die Kette mit „seq 1 statt 3“.
- **Aufwärmlauf bei gemischten Backends (Review, 13.11.2026):** Beide Wege werden
  gewärmt, und nach einem 404 auch der Chat-Weg.

- **Review-Befunde Kerndateien (13.11.2026):** Im Review der Kerndateien
  (`guard.js`, `index.js`, `audit.js`, `reviewer.js`) wurden Umgehungen
  bestätigt, die Befehle fälschlich erlaubten. Behoben in `guard.js`:
  - `#` innerhalb eines Strings schnitt den Rest der Zeile ab. Ein Kommentar
    endet jetzt nur außerhalb von Anführungszeichen.
  - `$( … )` in doppelt gequoteten Strings sowie `@( … )` und `@{ … }` werden
    als eigene Teilausdrücke geprüft. `stash@{0}` bleibt ein Index.
  - PowerShell-Abkürzungen von Netz-Parametern (`-M`, `-B`, `-OutF`) gelten als
    die gesperrten Parameter.
  - `git config --unset`, `--add`, `--replace-all`, `--edit` sind Schreibformen.
    `git stash` ohne Unterbefehl und `git stash -u` sind Schreibformen; lesend
    bleiben nur `list` und `show`.
  - `New-Object` ist nur für wenige reine Lesetypen erlaubt (Puffer, Zähler,
    Listen). `WebClient`, `StreamWriter` u. a. sind Rückfrage.
  - `-Target` (z. B. `New-Item -ItemType Junction`) zählt als Schreibziel.
  - Außerhalb-Schreiben wird verweigert, auch wenn der übrige Befehl unlesbar
    ist. Vorher ging der ganze Befehl an das Modell.
  - MCP: `sync` ist mehrdeutig. Neben einem Lesewort (`sync_status`) gilt der
    Aufruf als schreibend. Ohne Lesewort bleibt die Einordnung offen.
  In `index.js` sieht das Modell jetzt auch die Befehlsfelder der Metadaten, nicht
  nur `resources`. In `reviewer.js` fängt der Start einen fehlenden `pwsh`
  ab, statt den Host zu beenden. Tests: 708/708, Verdrahtung 13/13, MCP 33/33.
  Offen: siehe `COMPACTIONS.md`.
- **Sicherheitsbefunde aus dem Codex-Security-Scan (10.11.2026):**
  Copy/Move/Replace prüfen Quelle, Ziel und Backup; Schreibanweisungen werden
  sequenziell mit dem jeweils gültigen Arbeitsordner und den gültigen Bindungen
  geprüft; unklare Bindungen sowie nicht auflösbarer Kontrollfluss und
  Location-Stack sind `deny`; abgekürzte Löschflags (`-r`, `-fo`) und
  punktierte Verzeichnisziele lösen die Löschrückfrage aus; Diagnose-Logs
  enthalten keine rohen Befehlstexte und liegen in einem privaten Verzeichnis
  (`diagnostics.js`). 686/686 Tests, 13/13 Verdrahtung, 33/33 MCP-Fälle.

### Dokumentiert

- **Actions-Pinning als hohe technische Schuld aufgenommen (27.11.2026):**
  `zizmor 1.33.1` meldet 20 Befunde in `permission-guard`, davon 9 hohe
  (`uses:` mit Tags statt Commit-SHAs) und 6 niedrige
  (`persist-credentials`). Ein beweglicher Tag kann auf fremden Code zeigen.
  Ziel: alle Actions auf SHAs pinnen, danach zizmor als Required Check. Details
  und Reihenfolge in `PLANUNG.md`.
- **SECURITY.md ohne Zeilennummern (27.11.2026):** Verweise auf Codezeilen
  durch Funktionsnamen ersetzt (`evaluate()`, `scopeEdit()`, `scopeWebfetch()`,
  `guardOptions()`, `review()`, `neverAutoApprove()`, `decide()`, `main()`,
  `hashRecord()`, `appendRecord()`, `checkAnchor()`, `verifyChain()`); bei
  Konfigurationswerten stehen die Schlüssel (`apiKeyEnv`, `resultShield`,
  `gitShadow`). Die Zeilen waren seit dem Wachstum von `guard.js` verschoben.
- **SECURITY.md-Runde 24.11.2026: G-02, D01, G-07 Komponenten, G-08
  (Nachtrag aus dem Parent):** G-02 als akzeptierte Grenze bestätigt
  (Audit-Kette ist keine Signatur; Single-User/Loopback, kein Code). D01:
  Tippfehler in `~/.agents/references/harness-threat-model.md`, A6-Stand in
  `SECURITY.md`, Server-Modus und MCP-als-Fremdes in `SECURITY-OPENCODE.md`
  sowie die Codex-Drei-Grade in `SECURITY-CODEX.md` korrigiert. G-07:
  `opencode.json` je Komponente (`tools/codex-picker`,
  `tools/ai-prompt-manager`, `tools/permission-guard`) mit `instructions`;
  `check_jsonc.py` meldet `JSONC GUELTIG`, die GUI-Ladeprobe blieb offen.
  G-08: `.github/CODEOWNERS` plus Branch-Schutz (Owner-Review, 1 Freigabe) in
  vier öffentlichen Repos; `permission-guard` hatte den Schutz vorbestehend, die
  0-Approval-Rulesets folgten am 27.11. Private Repos ohne Pro nicht schützbar,
  vier Kandidaten für eine spätere Öffentlichmachung notiert. Quelle: Parent
  `CHANGELOG.md` Zeile 99–106 (verlinkt, nicht kopiert).
- **Kaltstart über den Plugin-Pfad belegt (24.11.2026):** `ensureRunning` aus
  dem deployten `reviewer.js` aufgerufen, nachdem Watchdog und Server aus
  waren: `started` nach 26 ms, `/health` ok nach 5059 ms, `/v1/models` nennt
  `Kev-4B-Q4_K_M.gguf`, Start-Log „Reviewer bereit", genau ein Prozess
  (PID 17984). Gegenprobe bei laufendem Server: `already` nach 21 ms, kein
  zweiter Prozess. Die 5,1 s sind Dateicache, kein Kaltstart von der Platte;
  `warmupTimeoutMs` 90 s deckt den gemessenen Worst Case (~34 s). Die Zeile
  `setup: Server gestartet` aus `index.js` braucht den nächsten
  OpenCode-Neustart. Kein Code geändert; Details in `PLANUNG.md`.
- **G2 im Betrieb ausgezählt (21.11.2026):** `guard.log` enthält 181
  `shield annotate`-Zeilen, davon 48 mit `verdacht=` (47 × `rollenzeile`,
  1 × `chat-marker`). Ob das echte Fälle sind, ist offen — das Audit-Log
  speichert die G2-Familie nicht. Eine Kontrollprobe mit vier harmlosen
  Notizzeilen ergab vier Treffer; `rollenzeile` matcht also auch normale
  Markdown- und Log-Zeilen. `PLANUNG.md` hält den Befund und den nächsten
  Schritt fest (Stichprobe der Treffer); G3 bleibt bis dahin zurückgestellt.
- **README als Einstieg, Fachliches nach `METHODOLOGY.md` (21.11.2026):** Die
  README war auf rund 1470 Zeilen gewachsen und hatte die Rolle eines
  Entscheidungsprotokolls übernommen. Neu: `METHODOLOGY.md` und
  `METHODOLOGY_de.md` tragen das Fachliche (Regelwerk im Detail, Listen der
  erlaubten Befehle, Befehlszerlegung, Git-Muster, Ebene 1, MCP-Urteil,
  Messverfahren, Änderbarkeit, Codex-Gegenüberstellung). `README.md` und
  `README_de.md` sind Einstieg für Erstnutzer (rund 290 Zeilen): Problem,
  Lösung, Installation, Einrichten, Verbotsliste, Grenzen, Testbefehle,
  Weiterlesen. Die datierten Stände vom 13.11. und 20.11. stehen jetzt in
  `PLANUNG.md`. Inhalte wurden verschoben, nicht neu geschrieben; geprüft mit
  einem Zeilenvergleich gegen die alte Fassung. Die Installationszeile
  `npm ci` stand zwischen diesen Ständen und wäre fast mitgegangen — sie steht
  jetzt in der README unter Installation. Alle Tabellen der vier Dateien sind
  ausgerichtet (`staging/check-tables.mjs`). Kein Code geändert.
- **Messschwellen über Umgebungsvariablen (21.11.2026):** `README.md` und
  `README_de.md` nennen jetzt die vollständige Liste der Umgebungsvariablen —
  ergänzt um `_BACKEND`, `_SHELL_BACKEND`, `_THRESHOLD` und `_SHELL_THRESHOLD`
  samt zulässigem Band (0,5 bis unter 1,0, sonst wird der Wert verworfen). Neu
  ist außerdem der Ablageort der Konfigurationsdatei: gelesen wird sie neben
  `reviewer.js`, im Repository also unter `src/`. Eine Datei im Repo-Root bleibt
  seit dem Umzug nach `src/` wirkungslos, und es gelten still die Vorgaben
  0,70/0,65. Belegt mit `staging/probe-config.mjs`: ohne Variablen
  `shellThreshold` 0,65, mit Variablen 0,50. Die Gegenprobe
  `staging/gegenprobe.ps1` setzt ihre Schwellen deshalb über
  `PERMISSION_GUARD_REVIEWER_THRESHOLD` und
  `PERMISSION_GUARD_REVIEWER_SHELL_THRESHOLD` statt über eine Datei. Beide
  READMEs beschreiben außerdem das Messverfahren (Vormessung und Gegenprobe) und
  tragen die Nachmessung vom 21.11.2026. Kein Code geändert.
- **Abschluss der Guard- und CPU-Arbeiten (17.11.2026):** `README.md` und
  `README_de.md` beschreiben nun auch die rekursive Blockprüfung,
  `scopeEdit()` samt physischer Link-Auflösung und das Nachwärmen nach einem
  Timeout; beide nennen 873 Unit- und 17 Integrationsfälle. `PLANUNG.md` hält
  die Review- und Messkette, den GPU-Standard und den Abschlussstand fest.
  `COMPACTIONS.md` dokumentiert Entscheidungen und nächsten Schritt. Der Stand
  wurde über `deploy.ps1` übertragen und per SHA256 verglichen; kein neuer ADR,
  weil die Betriebsentscheidungen reversibel sind.
- **Zwei Implementierungen (15.11.2026):** `README.md` hat den Abschnitt „Zwei
  Implementierungen: OpenCode und Codex“ zwischen „Was nicht erlaubt wird“ und
  „Git-Muster“. Er stellt beide Programme gegenüber (Einstieg, Prüfcode,
  Urteile, Grundlage, Modell, Laufzeit, Fehlerfall, Tests), nennt die gemeinsam
  gesperrten Muster und den Wartungshinweis, dass es keinen gemeinsamen Katalog
  gibt. Zahlen: 726/726 Fälle hier, 77 Fälle im Codex-Guard. Keine Codeänderung.
- **Befehlszerlegung und Befehlsstil (12.11.2026):** `README.md` hat einen neuen
  Abschnitt „Befehlszerlegung und Befehlsstil“ vor „Ebene 1“ (seit der
  späteren Verlagerung nach `METHODOLOGY.md`/`METHODOLOGY_de.md` dort). Er
  beschreibt die
  Segmentierung, die Modellprüfung je Segment und die Einordnung der
  Umleitungen. Keine Codeänderung.
- **Abnahme-Nacharbeiten zur Welle 1 (18.11.2026, acht Blocker):** Bindungen verfallen bei Zuweisung im Kontrollfluss (`if/else/try/...`, sonst bliebe `$p=$x` im Block unsichtbar); `-Headers $h`/`-Headers:$h` bleiben `ask`; die Chat-Darstellung (formatiertes JSON) wird vor dem Limit geschnitten geprueft — je Pfad Systemone und Chat nachgewiesen; erkannte sende-/schreibende Parameter (`-OutFile:`, `gh -f..`, `--basetemp=..`) bleiben `ask` ohne Modellweg (Verdrahtungstest mit permissiver Attrappe); Codex-Hook erkennt `-Recurse:$true` und `rm -rfd`; ein Klammerausdruck im `File::Open`-Argument bleibt `ask`, die Dreiargument-Leseform wieder `allow`; Headerwert `Accept='text/plain;q=0.9'` korrekt geparst; personenbezogener Pfad in `docs/Claude Auto Modus …:571` maskiert (`C:/outside/permission-guard`); beide READMEs nennen 32000 Zeichen statt 16 KB. Gate: `test.mjs` 921/921, `pytest` 149 bestanden und 1 uebersprungen, `test-index` 19/19, `bench-model` 14/14 einstimmig.
- **2. Abnahme (18.11.2026):** Schleifenvariable einer `foreach`-Zuweisung verfaellt jetzt mit (`$p`-Bindung im Loop, auch `${p}`-Formen); Header-Hashtabellen werden vollstaendig geprueft (`@{Accept='ok';Authorization='demo'}`) und Parameterabkuerzungen (`-He`, `-Head`) erkannt; `File::Open`-Argumente nur exakt als Enum oder Zeichenkettenform anerkannt (kein Suffix-Vergleich); unsichere `File::Open`-Argumente bleiben `ask` ohne Modellweg (Verdrahtungstest mit permissiver Attrappe); `unpruefbar`-Gruende enthalten keine Befehlswerte mehr (Diagnose-Log-Regressionstest, Dummy: 0 Treffer); Codex-Hook erkennt Kurzbuendel beliebiger Laenge (`rm -rffvd`); `test.mjs` nutzt neutralen Pfad `C:/outside/run.py` (CI-Privacy-Scan); Fix-Log-Pfade maskiert. Gate: `test.mjs` 925/925, `test-index` 23/23, `pytest` 149 bestanden und 1 uebersprungen, `bench-model` 14/14 einstimmig.
- **3. Abnahme (18.11.2026):** Kontrollfluss-Bindungen vollstaendig ungültig (auch `${p}`, innere Schleifenvariablen, Skriptbloecke); `${p}=Schreibbefehl` wird RHS-klassifiziert (deny ausserhalb); Header-Hashtabelle wird dem echten Parameterwert zugeordnet (zitierte URL täuscht sie nicht vor) und numerische Variablen (`$1`) abgelehnt; `File::Open`-Argumente zitatsbewusst zerlegt (Komma im Dateinamen kein Trenner); Codex-Hook erkennt `-irf` und unbekannte rekursive Bündel (deny); Gründe und `commandSummary()` ohne Befehlswerte, Log-Test mit `guardLogDir()` und Positivnachweis. Weg-A-Prinzip: unsicher → `ask` → Reviewer nur bei statischem `ask` → sonst `ask`. Gate: `test.mjs` 932/932, `test-index` 23/23, `pytest` 149 bestanden und 1 uebersprungen, `bench-model` 14/14 einstimmig.
- **Review-Welle 1, P0-1 bis P0-11 (18.11.2026, Basis `ceb85cf`):** elf belegte
  Umgehungen geschlossen, je ein Negativtest (P0-8 vier Faelle, je ein Fall je
  Ordner plus deny-Prioritaet in beiden Reihenfolgen; P0-5 ergaenzte
  Antworttests). `test.mjs` 913/913, `pytest` 148 bestanden und 1
  uebersprungen, `bench-mcp` 33/33, `test-wiring` 13/13, `test-index` 17/17,
  Ruff, Ruff-Format und Pyright gruen; `bench-model` 14/14 und `bench-shell`
  23/23 einstimmig gegen den laufenden Reviewer gemessen. Details je Befund in
  `.full-review/fix-log.md`. Im Einzelnen: P0-8 `scopeEdit()` fragt `.githooks`
  und `.github` wie der Shell-Weg nach (`writeAskOnly`), deny gewinnt
  unabhaengig von der Zielreihenfolge; P0-5 nur exakt „Ja"/„Yes" (nach Trim,
  Satzzeichen `.`/`!` am Ende erlaubt, kein Praefix); P0-1 Netz-Parameter am
  Doppelpunkt wie am Gleichheitszeichen zerlegt; P0-2 `gh api -f/-F/-X`
  angehaengt als sendend; P0-9 `--basetemp` in allen Formen `ask`; P0-10
  vertrauliche und unbekannte Header `ask`; P0-3 `[System.IO.File]` nur
  nachweislich lesend (`Open` nur mit `FileMode::Open` + `FileAccess::Read`);
  P0-4 Bindungen sequenziell, unaufloesbare Variable `ask` ohne Modellweg;
  P0-6/P0-7 Codex-Hook: angehaengte Git-Optionen, gebuendelte Schalter
  (`-rfv`), Abkuerzung (`-Rec`), Array-Ziele, alles `deny`; P0-11 jede
  Kuerzung/Tiefenbegrenzung ohne Modell `ask` und Grenze 32000 Zeichen
  (Guard-Oversized 16 KB → 32 KB, Server `-c 32768`). Offen bleiben: P0-5
  Prompt-Schaerfung (Textvorschlag in `PLANUNG.md`), andere pytest-Optionen
  als `--basetemp` (nicht bewiesen, eigene Probe noetig), Shell-Pfad von
  P1-03 (nur Edit-Pfad geschlossen).

- **Guard-Grundlage vom 22.10.2026 (Nachtrag aus dem Parent):** An dem Tag
  entstanden Netz-Lesen (`classifyNetwork()`: `Invoke-WebRequest`/
  `Invoke-RestMethod` inkl. Aliase, GET/HEAD, kein `-OutFile`/`-Body`), die enge
  Python-Freigabe (`python -m pytest` und `python -m ruff check` lesend,
  `ruff format`/`--fix` als Zielpfadprüfung), die CLI-Allowlists für `opencode`
  und `firecrawl`, die Verweigerung unlesbarer Formen (`&`/Dot-Sourcing) und die
  Geheimnis-Ausnahme für Such-Ersetzungen. Der Teststand wuchs von 89 auf 232
  Fälle. Die Tagesdetails (Punkt 8.1–8.8, Replay-Zahlen, Deploy-Belege) stehen
  im Parent; Quelle: Parent `CHANGELOG.md` Zeile 667 und 812–893 (verlinkt,
  nicht kopiert).

## [0.1.0] - 2026-11-05

### Hinzugefügt
- **Urteilsdatei für Skill-Skripte (05.11.2026):** `skill-verdicts.mjs`
  verdichtet die SkillSpector-Berichte und die Prüfprotokolle zu
  `~/.agents/skill-reviews/verdicts.json`. Der Guard liest die Datei nur und
  vertraut einem Skript ausschließlich bei `decision: "trust"` und passendem
  SHA256; jede Änderung fällt auf `ask` zurück. Die statische Liste
  `TRUSTED_SKILL_DIRS` bleibt die Untergrenze. Neun Tests (530/530).
  `--reports` ist wiederholbar (späteres Verzeichnis gewinnt je Skill), jeder
  Eintrag nennt seinen Berichtslauf. Stand: zehn Skills, 78 Skripte, eine
  Freigabe (`nemo-retriever` nach Protokoll vom 25.10.), keine Abweichung.
  Neue Berichte vom 05.11. für `.system`, `prompt-engineering-patterns` und
  `python-project-bootstrap`; `.system` hat keine eigene `SKILL.md`, der
  Sammellauf endet deshalb mit Exitcode 1 bei gültigem Bericht (95,6 %
  Abdeckung, 12 Befunde).
- **Betriebsarten der Urteilsdatei (05.11.2026):** `skill-verdicts.mjs` kennt
  jetzt `--refresh` (Hashes und Entscheidungen fortschreiben, ohne Berichte)
  und `--verify` (Abgleich, Exitcode 1 bei Abweichung). Der `pre-commit` im
  Skill-Repo ruft `--refresh` auf, sobald Skill-Dateien gestaged sind, und
  stagt die Datei mit; die CI ruft `--verify`. Beide kommen ohne Scanner,
  Netz und Schlüssel aus. Der Hook blockiert nicht versionierte Python-Dateien
  unter `skills/` und unvollständig gestagte Python-Änderungen, weil die Datei
  sonst einen Stand beschriebe, der nicht im Commit ist. `pre-push` prüft mit
  `--verify` nach, damit kein veralteter Stand hinausgeht, und `--refresh`
  meldet neue Skills als `neu aufgenommen (ohne Bericht): <name>`. Dreizehn
  Hook-Fälle und elf Werkzeugfälle in einem temporären Repo geprüft.
- **Ebene 3 als Entscheidungsmodell (05.11.2026):** `mcpBackend: "systemone"`
  befragt `/v1/systemone` statt Text zu erzeugen; `mcpThreshold` (0,7)
  entscheidet über die Wahrscheinlichkeit für „reads". Gemessen mit Clef-Flash
  (Q4_K_M, 6,3 GB): 14/14, Rückfrage ≤ 0,458 gegen Freigabe ≥ 0,884, 75 ms;
  Gate 33/33 und 3/3. Laya (421M) verworfen (8/14). Das Audit speichert die
  Wahrscheinlichkeit. 13 neue Tests (570/570).
- **Ebene 1 über das Entscheidungsmodell (05.11.2026):** `shellBackend:
  "systemone"` und `shellThreshold`; je Segment eine Anfrage, das schwächste
  Ergebnis zählt, der statische `neverAutoApprove`-Filter bleibt davor.
  Gemessen an 14 Shell-Befehlen: 14/14, Freigaben 0,94–0,97, Änderungen
  0,02–0,06. Drei Integrationstests (573/573).
- **Betrieb (05.11.2026):** `start-reviewer.ps1` schreibt eine PID-Datei
  (`-Stop` findet den Server zuverlässig), kennt `-DraftPath` für
  Speculative-Decoding-Drafter und prüft die Belegung über `/health` statt über
  `netstat`. `package.json` und `deploy.ps1` führen `audit.js`,
  `verify-audit.mjs`, `mcp-report.mjs`, `bench-model.mjs` und
  `mcp-model-cases.jsonl`; die Konfigurationsvorlage dokumentiert `mcpBackend`,
  `mcpThreshold`, `shellBackend` und `shellThreshold`.
- **Ebene-3-Prompt (05.11.2026):** Kompakte Fassung mit vier Beispielen; das
  Modell sieht jetzt nur noch Regel, Werkzeug, Absicht, Zielarten und Argumente.
  Messreihe `bench-model.mjs` mit 14 Graubereich-Fällen (`mcp-model-cases.jsonl`):
  vorher 8/14 (Trivialniveau), nachher 12/14, 14/14 einstimmig. Rollen- und
  Felderklärung verschlechterte auf 8/14, eine einzelne Kontextzeile auf 11/14.
  Feste Fälle unverändert 33/33 und 3/3. Wegen Streuung bei `temperature 0`
  misst die Reihe mit Seed 42 und ohne Prompt-Cache (`deterministic`).
- **F: Auswertung (05.11.2026):** `mcp-report.mjs` liest die Audit-Kette und
  zählt nach Werkzeug, Absicht, Entscheidung, Schicht und Modus, zeigt die
  Matrix Effekt→Urteil, Auffälligkeiten, offene Aufrufe und Ebene-3-Gründe;
  `--since`, `--days`, `--json`. Am Ende steht der Stand der Kriterien.
  13 Tests (556/556). Erster Lauf: 1 Aufruf, 1 Tag, 1 Werkzeug.
- **Audit-Kette (05.11.2026):** `audit.js` schreibt je MCP-Aufruf einen
  Entscheidungs- und einen Ergebnisdatensatz, verknüpft über Sitzung, Werkzeug
  und Argument-Hash (D0: `source.id` gilt je `execute`-Block). Nur Feldnamen,
  Zielarten, Flags und Hashes; Rotation bei 5 MB über die Generationen hinweg.
  `verify-audit.mjs` prüft die Kette und endet beim ersten Bruch mit Exit 1.
  13 Tests (543/543), deployt; Lebendtest ergab zwei Datensätze mit gleicher
  Kennung und intakter Kette.
- **D0 belegt (05.11.2026):** Der MCP-Pfad feuert im Code Mode. `permission.evaluate`
  kommt mit `action=<server>_<tool>` und `metadata.input`; `source.id` ist
  vorhanden und gleich der `id` aus `execute.after`, gilt aber je
  `execute`-Block, nicht je Aufruf (zwei Aufrufe, dieselbe ID). `execute.after`
  feuert für jedes MCP-Werkzeug und zusätzlich für `execute` selbst. Folge:
  Korrelation über `sessionID` + Werkzeug + Argument-Hash + Zeitfenster (Fall B
  im Plan), nicht über die ID allein. Sonde mit Feldnamen und ID-Hashes, keine
  Werte; nach dem Versuch entfernt.
- **Eine Freigabequelle (05.11.2026):** `TRUSTED_SKILL_DIRS` ist entfallen.
  Skills gelten nur noch über `verdicts.json` als lesbar; ohne passenden
  Hash bleibt jedes Skript Rückfrage. Grund: die Namensliste hätte eine
  Freigabe auch dann gehalten, wenn das Prüfprotokoll zu `ask` kommt.
- **Drei Prüfprotokolle (05.11.2026):** `markdown-table-formatting` (TRUST,
  Scanner-71 stammt nur aus einem inzwischen entfernten `__pycache__`),
  `monthly-price-benchmark-workbook` (TRUST, Skript liest nur und schreibt den
  Bericht) und `gemma-dev` (ASK: Modell-Download, lokaler Webserver, Vertex AI
  mit Cloud-Anmeldedaten). Stand: 3 `trust`, 7 `ask`.
- `PLANUNG.md`: Weg zum eigenständigen Repository (S0–S6) und die noch
  offenen MCP-Schritte D–G.

### Geändert

- **Globale MCP-Beobachtung (05.11.2026):** Der globale Plugin-Kontext
  (Basis = Benutzerprofil) registriert jetzt nur den MCP-Zweig. Shell-Regeln
  bleiben auf den Projektkontext beschränkt; `contextScope()` kapselt die
  Grenze, drei Tests decken Home, Projekt und ähnliche Namen ab. 521/521
  bestanden, deployt. `MCP_GATING_MODE` bleibt `"shadow"`.
- **S0 Sanitizing (05.11.2026):** Fixtures in `mcp-cases.jsonl` auf `team` und
  `lumen` umgestellt. Die Erwartungen (`want`, `layer`, `why`) blieben
  unverändert; `bench-mcp.mjs` meldet weiter 33/33.
- Alle Commits mit neutraler Identität neu geschrieben. Die vor dem 05.11.2026
  zitierten Hashes sind ungültig; die Sicherung liegt außerhalb des
  Repositories.
- Zwei lokale Notizen unter `docs/` per `.gitignore` ausgeschlossen. Sie
  bleiben auf der Platte und gehören nicht ins Repository.

## Nachtrag (07.12.2026)

- **Standardpfad für `llama-server.exe` auf den RTX-Build umgestellt:** Die
  drei Skripte `scripts/start-reviewer.ps1`, `scripts/bench-quality.ps1` und
  `scripts/bench-reviewer.ps1` nannten als Standardwert für `-Server`
  `C:\Program Files\llama.cpp\llama-server.exe`. Diesen Ordner gibt es auf der
  Workstation nicht; der Build liegt unter dem Ordner `Llama.cpp-rtx5060ti`.
  Die Suche selbst ist mit diesem Commit neu eingeführt: Am 04.12.2026 nahmen
  die Skripte den Pfad allein aus `-Server` (Default
  `C:\Program Files\llama.cpp\llama-server.exe`). Seit diesem Commit kommt der
  Pfad aus `-Server`, sonst `LLAMA_CPP_SERVER_EXE`, sonst `PATH`, sonst dem
  neuen Standardpfad `C:\Program Files\Llama.cpp-rtx5060ti\bin\llama-server.exe`.
  Zusätzlich ist in `CHANGELOG.md` der Eintrag vom 12.11.2026 um die spätere
  Verlagerung ergänzt: Der Abschnitt „Befehlszerlegung und Befehlsstil“ ist dort
  für den 12.11.2026 als Abschnitt der `README.md` verzeichnet; belegt
  ist dieser Stand per 06e7da1 (13.11.2026), ein früherer uncommitteter Stand
  ist weder bestätigt noch ausgeschlossen (eine deutsche Fassung `README_de.md`
  entstand erst am 15.11.2026). Verlagert wurde er erst mit der Methodologie nach
  `METHODOLOGY.md`/`METHODOLOGY_de.md`. Risiko: Auf einem Rechner ohne
  diesen Ordner trifft der Standardpfad ins Leere; dann greifen Parameter oder
  Variable, und die Abbruchmeldung bleibt eindeutig (fail closed). Kein Server
  gestartet, keine Modellmessung.

- **Korrektur der Korrektur (07.12.2026):** Ein am selben Tag gesetzter Satz
  hatte den Abschnitt vom 12.11.2026 der `METHODOLOGY.md` zugeordnet und damit
  die Historie verfälscht. Belege: `git show 06e7da1:README.md` zeigt den
  Abschnitt in der README; `add47fd` legt `METHODOLOGY.md`/`METHODOLOGY_de.md`
  erst an und kürzt beide READMEs. Der Eintrag vom 12.11.2026 nennt deshalb
  wieder die README als damaligen Ort und ergänzt nur die spätere Verlagerung.
  Nachträglich präzisiert: Der Nachtrag oben nennt den alten Pfad
  `C:\Program Files\llama.cpp\llama-server.exe` jetzt als Standardwert für
  `-Server` statt als letzten Suchkandidaten, und die Datumsangabe zum
  README-Abschnitt trennt den Eintrag vom 12.11.2026 von seinem Beleg per
  06e7da1 (13.11.2026).
- **Nachtrag (07.12.2026):** Die Formulierung „alleiniger Inhalt der
  `README.md`“ oben war falsch; `git show 06e7da1:README.md` enthält 15 Kapitel.
  Sie lautet jetzt „als Abschnitt der `README.md` verzeichnet“. Die vorsichtige
  Datumsabgrenzung bleibt unverändert.

## Nachtrag (07.12.2026) — MCP-Gating

- **MCP-Gating bleibt `active` (Nutzerentscheidung).** Siehe den `PLANUNG.md`-
  Nachtrag vom selben Tag. `MCP_GATING_MODE` bleibt `"active"`; die Messung
  über `mcp-report.mjs` läuft weiter. Kein neues Ereignis am 05.11.2026, keine
  Rückdatierung.
