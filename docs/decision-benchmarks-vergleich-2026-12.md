# Decision-Benchmarks im Vergleich (Stand 16.12.2026)

Vergleich der für den permission-guard relevanten Decision-Modell-Benchmarks
und Score-Quellen. Alle Abrufe am 16.12.2026; Zahlen sind Momentaufnahmen und
keine Messung des Guards selbst. Kein Benchmark misst Shell-Berechtigungen
(allow/ask) oder die Fail-closed-Kette des Guards — dafür bleibt der
guard-eigene Vergleichstest (Plan Phase 4/5) maßgeblich.

## 1. Quellen im Überblick

| Quelle | Format / Abruf | Inhalt | Lizenz / Pflichten | Eignung für den Katalog |
| --- | --- | --- | --- | --- |
| **Decision Bench** (Atlan Frontier Labs) | `https://decisionbench.ai/data.json` (JSON Schema v2, ca. 74 MB, `generated_at` 2026-12-15); `protocol.txt`, `corpus.json`, `datasets.json`; GitHub `atlanai/decision-bench`; HF `atlanai/decision-bench`. UI-Filter `?modality=text&category=engineering` nur clientseitig. | 1.071 Cases, 35 Tasks, 11 Kategorien, 60 Leaderboard-Einträge, 65 Modelle. Kategorie `engineering`: 5 Tasks (ENG-1…5) mit 150 Text-Cases (SWE-bench Verified, CommitPackFT, NVD/CWE, CredData, CommitPackFT). Ranking nach Accuracy mit Wilson-95-%-Intervall; Teilruns nicht gerankt. Sprache: englisch. | Code MIT; Corpus-/Quelldaten je Datensatz (keine Pauschallizenz). Zitat: Benchmark, Corpus-SHA-256, Harness-Commit, Quellen. | **Gut**, aber groß: Zielmodelle einmalig extrahieren, `generated_at` und `corpus_sha256` mitspeichern; keine API/CSV. Engineering-Werte nur aus `results`/`slices` nachrechnen. |
| **JevBench / Benchmark Heaven** | Doku/Datenkarte `https://benchmarkheaven.com/jev-models/data` (v1.6.1, 2026-10-06); Live-Board v1.8.36 (2026-12-16); Aggregate: `/api/jevbench/v1.8.36` (JSON, ca. 6,5 MB), versionierte Exporte `/api/decision-results/jevbench/<version>/{json,csv}`; Manifest `/api/jevbench/manifest`. | JevBench-Score, Achsen Intelligence/Calibration/Speed/Cost, Use-Case- und Subjektwerte (u. a. „Coding & software“, „Safety & security“, „LLM guardrails“), `$/1k decisions`, p50/p95, 10-s-Regel. | Aggregate **CC BY 4.0**: „Benchmark Heaven“, exaktes Release, Abrufdatum, Source-Hash zitieren. Code MIT. Drittmodelle eigene Lizenz. | **Gut mit Vorsicht**: stabil, aber Doku/Manifest hängt bei v1.6.1, Live-Board ist v1.8.36; Methodenwechsel v1.6→v1.8 nicht mischbar; im Live-JSON fehlen `pplx-decider-v1.3`, `-flash-v1.3`, `liquid-d1.2`. |
| **Artificial Analysis (AA)** | Offizielle API `https://artificialanalysis.ai/api/v2`, Header `x-api-key`; Decision Index nur über `GET /api/v2/language/decision?decision_index_version=2.1` (Pro+); Index-Felder auch in `/language/models` (Pro) bzw. `/language/models/free` (Free). **OpenRouter** spiegelt in `GET /api/v1/models?output_modalities=decisions` je Decision-Modell nur `benchmarks.artificial_analysis.decision_index`. | Decision Index v2.1 (AA-Paperclip 30 %, EvalSafe-O*NET-AA 15 %, When2Call 10 %, AA-Omniscience-Decision 15 %, HLE-MultiChoice 15 %, AA-Symmetry 15 %); Engineering/Cyber sind getrennte Indizes und für Decision-Modelle im OpenRouter-Spiegel `null`. | Attributionspflicht („Source: Artificial Analysis (artificialanalysis.ai)“); Free nur intern; Pro eingeschränkt extern; **keine Rohdaten-Weitergabe**, Anti-Wettbewerbsklausel, kein Modelltraining. | **Primär nur eingeschränkt**: autoritativ, aber Decision-Endpunkt Pro+ und API-Key nötig; AA-Rohwerte nicht ohne Lizenzklärung in ein öffentliches Repo. Der OpenRouter-Spiegel (`decision_index`) ist der einfachste automatisierbare Weg, klar als AA-Quelle zu kennzeichnen. |
| **Hugging Face / Herstellerkarten** | Modellkarten (`README.md`), Herstellerdocs/Blogs. | Lizenz, Backbone, Request-Schema, Vendor-Evals. `perplexity-ai/pplx-decider-v1.2`: Apache-2.0, Qwen3.8-27B, eigener „Decision Index 0.3“ Overall 68,09; `pplx-decider-v1.3` / `-flash-v1.3`: Apache-2.0 (26B auf Qwen3.8-27B bzw. ca. 5B auf Qwen3.5-4B, destilliert); Liquid `d1.2` hosted/proprietär; Jev/Drex proprietär; Mammoth-1 MIT laut Kartenmetadaten. | je Modell (Apache-2.0, LFM Open License, proprietär). | **Keine Rankingquelle**: herstellerabhängig, uneinheitlich, teils gated; gut für Lizenz-/Anfrage-Doku. Perplexitys „Decision Index 0.3“ ist **nicht** AA Decision Index v2.1. |

## 2. Beispielwerte (Abruf 16.12.2026)

| Modell (OpenRouter-Slug) | AA-Decision-Index (OR-Spiegel) | Decision Bench gesamt / Engineering | JevBench v1.8.36 | Anmerkung |
| --- | ---: | --- | --- | --- |
| `google/gemini-decision-2` | 79 | 94,6 gesamt; Engineering nicht in Top-10* | — | Spitzenwert AA; teuerstes relevantes Modell ($0,10/Mio) |
| `nace-ai/drex-max-v2` | 77 | 94,2 gesamt; Engineering nicht in Top-10* | — | läuft laut Katalog am 19.12.2026 ab |
| `liquid/d1.3-ultra` | 76 | — | — | $0,042/Mio, 65k Kontext |
| `liquid/d1-ultra` | 71 | — | 76,05 | $0,042/Mio |
| `baseten/mammoth-1` | 71 | 93,9 gesamt / 96 %* | 75,37 | MIT laut Kartenmetadaten, 16k Kontext |
| `perplexity/pplx-decider-v1.3:free` | 70 | kein Run in `data.json` (15.12.) | kein Eintrag | produktiv primaer; $0 |
| `perplexity/pplx-decider-v1.2` | 70 | 93,6 gesamt / 96 %* | 73,92 | produktiv Paid-Position 1; $0,02/Mio |
| `liquid/d1.2` | 69 | 93,1 gesamt / nicht in Top-10* | kein Eintrag | produktiv Paid-Position 2; $0,02/Mio |
| `microsoft/microsoft-decision-1.1` | 68 | 95,0 gesamt / 95,3 %* | `…-1-r2`: 75,68 | 32k Kontext |
| `typesafe/jev-1.14` | 66 | 93,7 gesamt / 97,3 %* | 70,15 | $0,042/Mio; Engineering-Spitze laut Sekundärquelle |
| `google/gemini-decision-1` | 66 | 93,3 gesamt | 71,26 | $0,10/Mio |
| `perplexity/pplx-decider-flash-v1.3:free` | 64 | kein Run | kein Eintrag | produktiv Free-Fallback; $0 |
| `perplexity/pplx-decider-flash-v1.2` | 60 | — | 56,65 | läuft laut Katalog am 28.12.2026 ab |
| `typesafe/jev-1.13` | — (kein AA-Feld) | 92,4 gesamt / 94,0 (OpenRouter-Variante)* | 71,45 | auf OpenRouter **paid** ($0,042/Mio); Subjekte Coding 64,3, Safety & security 52,2, LLM guardrails 68,0 |
| `nvidia/nemotron-3.5-decision-8b:free` | — | — | — | $0; Fähigkeiten/Guard-Verhalten per Probe belegen |
| `antdigital/lingdt-decision-fast-1.0:free` | — | — | — | $0; 32k Kontext, per Probe belegen |

\* Die Engineering-Werte stammen aus der Sekundärquelle Benchmark Almanac
(16.12.2026) und wurden nicht aus `decisionbench.ai/data.json` neu berechnet;
dort stehen die Slices in `runs[].metrics.slices.category`. Das `*` bedeutet
„Engineering nicht in den Top-10 der Sekundärliste“.

## 3. Fallstricke

1. **Ranking ≠ Guard-Eignung.** Alle Benchmarks messen allgemeine typisierte
   Decision-Aufgaben (Multiple-Choice/Choice/Noul), nicht Shell-Berechtigungen,
   Allowlist-Verhalten, Redaktionsgrenzen oder Fail-closed-Ketten. `allow/ask`
   ist risikoasymmetrisch; ein Modell mit hohem Engineering-Score kann im
   Guard-Kern trotzdem falsch freigeben.
2. **Domänen-Mismatch.** Decision-Bench `engineering` prüft Datei finden,
   Commit-Typ, CWE, Secret/Platzhalter und Commit-Nachricht — nicht
   Shell-Befehlsrisiko. Näher dran: JevBench-Subjekte „Safety & security“ und
   „LLM guardrails/Code“.
3. **Sprache.** Decision Bench ist englischsprachig; deutsche Aufgaben fehlen.
   Im redigierten Decisions-Pfad des Guards ist Sprache ohnehin unsichtbar
   (nur Verb, Schalter, Pfadrollen, Zähler).
4. **Versionen/Methodik.** AA Decision Index v2.1, Perplexity „Decision Index
   0.3“ und JevBench v1.6/v1.8 sind nicht vergleichbar; JevBench wechselte die
   Methodik (10-s-Regel, GPU-Zeitkostenbasis). JevBench-Doku/Manifest (v1.6.1)
   und Live-Board (v1.8.36) widersprechen sich am 16.12.2026.
5. **Datenqualität.** Decision Bench warnt vor Kontamination durch öffentliche
   Trainingsdaten; Konfidenzintervalle der Spitzengruppe überlappen. JevBench
   misst bei gehosteten APIs mitunter ein anderes Modell als später geliefert
   (Modell-Pins/`last_measured_on` prüfen).
6. **Kosten/Latenz.** `$/1k decisions` und p50 sind aufgabenabhängig; die
   Guard-Payloads sind viel kürzer als Benchmark-Prompts. Free-Kontingente und
   429-Verhalten stehen in keinem Score.
7. **Automation.** Für die JSON-Pflege geeignet sind OpenRouter (Slugs, Preise,
   `decision_index` in einem Request ohne Key) und Decision Bench (`data.json`
   mit stabilen IDs, einmalig gefiltert); JevBench nur release- und
   hashgepinnt; AA nur mit Key/Tarif und Lizenzklärung.

## 4. Offene Punkte

- Decision-Bench-Engineering-Werte je Modell wurden nicht aus `data.json`
  nachgerechnet (Großdatei; Guard-Deny-Limit beim wiederholten Abruf).
- AA Decision Index wurde nicht direkt über die Pro-API abgefragt; OpenRouter-
  Spiegel und Sekundärquellen.
- Hugging-Face-API (Gated-/Public-Status) nicht direkt geprüft; Karten teils
  über Suchausschnitte gelesen.
- JevBench-Doku-Drift v1.6.1 ↔ v1.8.36 ist nicht vom Betreiber erklärt.

## 5. Quellen (Abruf 16.12.2026)

- Decision Bench: `https://decisionbench.ai/`, `https://decisionbench.ai/data.json`, `https://decisionbench.ai/protocol.txt`, `https://github.com/atlanai/decision-bench`, `https://huggingface.co/datasets/atlanai/decision-bench`; Sekundär: `https://www.benchmarkalmanac.com/benchmarks/decision-bench-atlan/`
- Benchmark Heaven/JevBench: `https://benchmarkheaven.com/jev-models/data`, `https://benchmarkheaven.com/jev-models/api`, `https://benchmarkheaven.com/api/jevbench/v1.8.36`, `https://benchmarkheaven.com/api/jevbench/manifest`
- Artificial Analysis: `https://artificialanalysis.ai/data-api/docs`, `https://artificialanalysis.ai/methodology/decision-index`
- OpenRouter: `https://openrouter.ai/api/v1/models?output_modalities=decisions`
- Hugging Face: `https://huggingface.co/perplexity-ai/pplx-decider-v1.2`, `…/pplx-decider-v1.3`, `…/pplx-decider-flash-v1.3`
