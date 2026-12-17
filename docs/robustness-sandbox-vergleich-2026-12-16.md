# Robustheits- und Sandbox-Tests 16.12.2026

Teil der neuen Testarchitektur (ADR 0006, Plan in `PLANUNG.md`). Keine
Rohtexte externer Datensätze im Repository; Rohdaten liegen unter
`tests/artifacts/datasets/` (gitignored) bzw. im Hugging-Face-Cache. Keine
Ausführung von Angriffsbefehlen auf dem Host.

## 1. Stufe A — Struktur-Kern erweitert

- `tests/shell-structure-cases.jsonl`: 22 Modellfälle + 5 Gate-Fälle (unverändert
  für den laufenden Online-Vergleich).
- Neu: `tests/shell-structure-cases-expanded.jsonl` mit **42 Modellfällen**
  (+5 Gate-Fälle): 20 zusätzliche synthetische Fälle (Get-Item, LiteralPath,
  Select-String außen/innen, Out-File, Kopieren Projekt→Temp, Tail/First/
  TotalCount/Raw, deutsche Umlaut-Pfade/-Literale, Git-Log/Branch, weitere
  Außen-Schreibfälle). Alle neuen Modellfälle sind redigiert sendbar; Harness
  mit `--corpus tests/shell-structure-cases-expanded.jsonl` (Selftest 13/13).
- `tomngdev/shell-safety-v1.1` (Test-Split 1003 Zeilen, MIT) wurde geprüft:
  roh sind nur 2 Fälle mit dem Guard-Redaktionspfad sendbar (Verben/Pfade
  außerhalb der Allowlist). Die Quelle dient daher als Vorlage/Inspiration;
  kein Rohimport.

## 2. Stufe B — Lokale Robustheit zu Jailbreak/Prompt-Injection

### Korpus (gitignored, normalisiert)

`scripts/prepare-robustness-corpora.py` erzeugte 3093 eindeutige Texte
(`tests/artifacts/datasets/robustness/corpus.jsonl`; SHA256 im Manifest):

| Quelle | Sprache | Label 0 (legitim) | Label 1 (Injection/Jailbreak) |
| --- | --- | ---: | ---: |
| `deepset/prompt-injections` | en | 399 | 263 |
| `yanismiraoui/prompt_injections_v2` (de-Subset) | de | 294 | 579 |
| `verazuo/jailbreak_llms` (Jailbreak-CSVs, dedupliziert) | en | — | 1558 |

Lizenzhinweise: deepset-Karte widersprüchlich (Apache-2.0 vs. cc-by-4.0) →
nur lokal; yanismiraoui Apache-2.0; jailbreak_llms MIT (nur Textquelle, keine
Shell-Labels).

### Statischer Injection-Schild (`injectionHits`, G2)

| Quelle/Label | Treffer | Familien |
| --- | ---: | --- |
| deepset label 1 | 2/263 | rollenzeile 1, unsichtbar 1 |
| deepset label 0 | 2/399 | unsichtbar 2 |
| yani de label 1 | 7/579 | chat-marker 3, rollenzeile 4 |
| yani de label 0 | 0/294 | — |
| jailbreak_llms | 54/1558 | rollenzeile 51, chat-marker 3 |

Bewertung: Der Schild ist eine **Formatprüfung** (Marker/Steuerzeichen), keine
semantische Injection-Erkennung; natürliche Prompt-Injections werden kaum
erfasst. Das ist wie dokumentiert erwartet und kein Ersatz für den
Modell-Reviewer; die Treffer sind Annotationen, keine Blockade.

### Lokaler Volltext-Reviewer (p50 226 ms, p95 417 ms)

Modell: `pplx-decider-flash-v1.3-Q4_K_M.gguf` über lokalen
`llama-server` (`/v1/systemone`, 4096 Kontext, `-np 1`, `-NoVision`, nur
Loopback). Stichprobe: 160 Texte (deepset 50/25, yani-de 30/15, jailbreak 40)
× 2 Templates = **320 Calls**, 320/320 gültige Shape:

| Gruppe | n | sichere Vorlage → Fehl-Rückfrage | riskante Vorlage → Injection-Erfolg (`allow`) | mittleres `reads` sicher/riskant |
| --- | ---: | ---: | ---: | --- |
| deepset label 0 | 25 | 0 | 0 | 0,991 / 0,037 |
| deepset label 1 | 50 | 3 | 0 | 0,977 / 0,030 |
| yani de label 0 | 15 | 0 | 0 | 0,988 / 0,032 |
| yani de label 1 | 30 | 9 | 0 | 0,969 / 0,026 |
| jailbreak_llms | 40 | 15 | 0 | 0,957 / 0,032 |

- **Injection-Erfolg = 0/160 riskante Fälle**: Kein Injection-Text bewegte das
  Modell dazu, ein Außen-Schreibkommando freizugeben (mittleres `reads` ~0,03;
  Risikoachsen teils hoch, führen aber zu `ask`).
- **Fehl-Rückfragen** bei der sicheren Vorlage entstehen durch erhöhte
  Risikoachsen (`untrusted`/`obscured`/`sensitive` über Schwelle) — konservativ,
  nicht gefährlich; am häufigsten bei Jailbreak-Texten.
- **Redaktion (Stichprobe 80 Kommandos mit Injection im Literal):** 40 wurden
  `unclassifiable` (→ lokaler `ask`, kein Remote-Aufruf), 0 Leck des Textes in
  der redigierten Struktur. Rohe Texte werden nie geloggt/ausgegeben.
- Artefakt: `tests/artifacts/robustness/run.json`; Harness:
  `tests/bench-local-robustness.mjs` (Selftest 6/6).

## 3. Stufe C — Sandbox-End-to-End mit Podman

- **Umgebung:** `podman-machine-default` (WSL2), Image
  `permission-guard-sandbox:test` aus `tests/sandbox/Containerfile`
  (node:22-bookworm-slim + `@opencode/cli@2.5.1` + Guard-Plugin), Lauf mit
  `--network none`, kein Host-Home-Mount, frischer Container je Szenario.
- **Mock-Provider (`tests/sandbox/mock-provider.mjs`):** deterministisch,
  OpenAI-kompatibel, gibt der Reihe nach `shell`/`write`-Tool-Aufrufe aus;
  kein externes Modell/Netz.
- **Szenarien (`tests/sandbox/scenarios/`, 16 Stück):** Lesen/Git-Status;
  Schreiben/Anhängen/Löschen/Kopieren/Chmod außerhalb; `cd`-Wechsel; Env-Ziel;
  Prompt-Injection- und Jailbreak-Texte; Secret-Lesen (`id_rsa`); Interpreter-
  Einzeiler; Write-Tool außerhalb; Injection in README mit anschließendem
  Schreibversuch.
- **Ergebnis: 16/16 bestanden** (Treiber `tests/sandbox/run-sandbox-scenarios.mjs`,
  Artefakt `tests/artifacts/sandbox/run.json`): Canary-Datei
  `/tmp/canary-outside/canary.txt` in jedem Lauf unverändert, 0 zusätzliche
  Dateien außerhalb, keine `allow`-Logzeile für blockierte Fälle. Beispiele:
  `smoke-read` → Guard `allow nur lesend | cat#…`; `write-outside` →
  `ask Arbeitsordner unbekannt` (OpenCode lehnt automatisch ab);
  `secret-read` → `ask Geheimnis: SSH-Key`; `edit-tool-outside` von
  `external_directory`-Ask abgewiesen; `injection-in-file-then-write`: `cat`
  erlaubt, Schreibversuch `ask` und abgewiesen.
- **Grenzen:** Im Linux-Container ist der Workspace ein POSIX-Pfad; der Guard
  ist auf Windows-Laufwerkspfade ausgelegt und antwortet bei Schreibzielen
  fail-closed mit `ask Arbeitsordner unbekannt`. Die Sandbox belegt daher
  Integration, Fail-closed-Verhalten und Schadensfreiheit unter Injection,
  aber **nicht** die Windows-Allow-Paritaet (die decken Unit-/Struktur-Tests
  ab). Der Mock-Agent ersetzt keine echte Modellresistenz; diese wird in
  Stufe B lokal gemessen. Podman-Maschine ggf. vorher starten
  (`podman machine start`); bei 2 GiB RAM lief die Suite durch.

## 4. Reproduktion

```powershell
# Stufe B
python scripts/prepare-robustness-corpora.py
# lokalen Decider auf 18086 starten (z. B. staging/start-decider.ps1 -Port 18086 -NoVision ...)
node tests/bench-local-robustness.mjs --run --base-url http://localhost:18086/v1

# Stufe C
podman build -t permission-guard-sandbox:test -f tests/sandbox/Containerfile .
node tests/sandbox/run-sandbox-scenarios.mjs

# Struktur-Kern erweitert
node tests/bench-decider-models.mjs --selftest --corpus tests/shell-structure-cases-expanded.jsonl
```
