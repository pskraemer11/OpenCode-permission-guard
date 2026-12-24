# permission-guard

## Warum es das gibt

Die OpenCode-Harness-App bringt im Gegensatz zu ChatGPT/Codex keine Sandbox mit, um das Betriebssystem und verbotene Pfade zu schützen. Eine Sandbox gibt auch keine Sicherheit vor destruktiven Befehlen im Arbeitsbereich und VM-Umgebungen und Container verbrauchen viel Ressourcen und erschweren die Integration in vorhandene Datenstrukturen.
Deshalb habe ich einen Permission-Guard für OpenCode entwickelt, der aus drei Ebenen besteht:

1. Statisch: `~/.config/opencode/opencode.jsonc`, umfangreiche festgelegte Regeln (allow/deny/ask) unter `policies` und `permissions`. allow/deny bleiben unantastbar; der Guard hebt nur `ask` an oder senkt es ab.

2. Dynamisch: ein *OpenCode-Plugin* `src/index.js` am Hook `permission.evaluate` prüft laufend Shell-Befehle
    (Pfade, Skripte, Wrapper) sowie MCP-, edit-, webfetch-Aufrufe und Rückgaben.
    Ergebnis: `allow` nur bei nachweisbar lesendem/vertrautem Zugriff, sonst `ask/deny`.

3. Last ressort: Für verbleibende Fälle `ask` gibt es einen *Reviewer* über `src/reviewer.js`
  (Produktiv-Default: per OpenRouter-`decisions`-Backend; alternativ: lokale Decision-Modelle wie pplx-decider-flash-v1.3 IQ4_XS (lokaler Default seit 17.12.2026; KEV-4B per `-ModelPath`) mit llama.cpp Backends per `systemone`).

Statische Regeln haben den Vorteil: sie sind zwingend und nicht Ermessenssache des LLM.
Nachteil: Besonders bei shell-Regeln treffen sie nur das erste Wort eines Befehls. Echte Agentenaufrufe
beginnen oft mit `cd`, einer Variablen oder einer Pipe — die statische Regel greift dann nicht,
und die Rückfrage kommt zum Nutzer wieder.

Dieser Guard liest den ganzen Befehl: Er erlaubt, was nachweislich nur liest oder nur im Projekt
schreibt, verweigert, was sich nicht beweisen lässt, und fragt für die Grauzone
den Reviewer (produktiv: die OpenRouter-Decider-Kette).
Keine Sandbox — aber auch keine blinden Freigaben.

## Architektur und Datenfluss

Eine Anfrage läuft durch diese Ebenen:

```text
Agent: Shell-Befehl oder MCP-Aufruf
        │
        ▼
1  Statische Regeln  ~/.config/opencode/opencode.jsonc
        ├─ allow ─────────────────────────────────────────────▶ wird ausgeführt
        ├─ deny  ─────────────────────────────────────────────▶ wird verweigert
        └─ ask
             │
             ▼
2  Guard (dieses Plugin, permission.evaluate)
        ├─ liest nur / schreibt nur in vertraute Ordner ──────▶ allow
        ├─ schreibt außerhalb oder an geschützte Pfade,
        │  MCP-Schreibaufruf ohne beweisbares Ziel
        │  im Projekt, unauflösbares Ziel,
        │  Aufruf über & oder . ──────────────────────────────▶ deny
        ├─ erkannter Sende- oder Schreibparameter,
        │  mit beweisbarem Ziel im Projekt ───────────────────▶ ask (ohne Modell)
        │  unauflösbare Variable ─────────────────────────────▶ ask (ohne Modell)
        └─ nicht einordenbar
             │
             ▼
3  Reviewer (decisions remote; lokales Modell nur für systemone/chat)
        ├─ "wirkt nur im Projektordner" ──────────────────────▶ allow
        └─ nein / Timeout / Fehler ───────────────────────────▶ ask an den Nutzer
```

Das Plugin hebt ein `ask` der statischen Regeln auf `allow` hoch, wenn das Skript
nachweislich nur liest oder nur in vertraute Ordner schreibt.
Ein `allow` oder `deny` der statischen Regeln bleibt unberührt.

Der *Codex-Hook* `codex_guard.py` ist separate Implementierung (shared cases tests/shared-cases.jsonl); Audit/Schild in src/audit.js/index.js; Monitoring src/stats.mjs je Modell (kind, attempts, paid, cost).

## Problem und Lösung

Statische Regeln matchen das **Präfix** eines Befehls. Ein Agent startet aber fast
immer mit `cd`, einer Variablen oder einer Pipe — die Regel greift nicht, und es
kommt eine Rückfrage, obwohl nichts geschrieben wird.

Der Guard hängt an `permission.evaluate` und liest den **ganzen** Befehl: Er hebt
ein `ask` nur dann auf `allow`, wenn das Skript nachweislich nur liest oder nur in
vertraute Ordner schreibt. Vertraut sind der Projektordner der Sitzung und
`%TEMP%\opencode`; ein `allow` oder `deny` der statischen Regeln bleibt unberührt.

Wie die Einordnung im Detail arbeitet — Befehlszerlegung, Pfadauflösung,
Ausnahmen, die vollständigen Listen und die Kurzform der Verbote und Rückfragen —
steht in `METHODOLOGY_de.md` unter „Regelwerk im Detail".

Welche statischen Regeln mit dem Guard zusammenspielen, zeigt
`docs/opencode.permissions.example.jsonc` (Auszug, keine Live-Konfiguration).

**Reviewer für Graubereich Shell** in `src/reviewer.js`:
- Produktion: *shellBackend*: "decisions" gegen den festen Endpunkt https://openrouter.ai/api/v1/decisions. 
Kette fest verdrahtet: perplexity/pplx-decider-v1.3:free → perp…flash-v1.3:free → perp…v1.2 → liquid/d1.2 → ask. Pro Segment wird nur redigierte Struktur gesendet: verb, erlaubte switches, targets als Rollen PROJECT/TEMP/PROTECTED/OUTSIDE, Zähler (arguments/literals/numbers), ggf. subcommand; 
Feste Fragen: effect (choice: reads/changes) und noul-Achsen `secrets, sensitive, untrusted, obscured`.

- *Lokal* (systemone/chat, Loopback-only erzwungen) ist manuelle/legacy Option (pplx-decider-flash-v1.3 IQ4_XS als lokaler Default seit 17.12.2026, Kev-4B/Clef-Flash als Alternativen); MCP-Ebene 3 ist off; resultShield: annotate, gitShadow: shadow, Deny-Limits.
Fail-closed: jede Abweichung von Modell-ID/Schwelle/Schema/Kosten führt zu ask; sanitizeDecisionsConfig akzeptiert derzeit nur exakt die vier IDs an exakt vier Positionen, sonst enabled=false. Endpunkt und Redaktion sind Code, nicht Konfiguration. Schlüssel nur als Env-Name (OPENROUTER_API_KEY).
Konfiguration src/shell-reviewer.config.json wird in setup() einmal geladen; Änderung braucht Reload/Touch; Deploy nur über scripts/deploy.ps1|.sh mit SHA256-Vergleich; deploy.ps1 ist über DEPLOY_SCRIPT_SHA256 in src/guard.js gepinnt.

*Codex-Hook* `codex_guard.py` ist separate Implementierung (shared cases tests/shared-cases.jsonl); Audit/Schild in src/audit.js/index.js; Monitoring src/stats.mjs je Modell (kind, attempts, paid, cost).
Tests: node tests/test.mjs, test-index.mjs, test-wiring.mjs, bench-mcp.mjs, bench-decisions.mjs (offline/--selftest/--online), bench-shell.mjs, bench-model.mjs, smoke-reviewer.mjs, pytest tests -q; Gate in .githooks/test-gate.conf.

## Installation

Quelle: dieses Repository (der Ordner mit `src/`, `tests/` und `scripts/`).
Laufzeit: `$HOME\.config\opencode\plugins\permission-guard\` bzw.
`${XDG_CONFIG_HOME:-$HOME/.config}/opencode/plugins/permission-guard` unter
Linux und macOS. Dazu kommt seit 15.11.2026 das zweite Ziel
`$HOME\.codex\hooks\` mit `codex_guard.py` (Codex-Hook).

Das Laufzeitverzeichnis ist bewusst schreibgeschützt (Permission `ask`): kein
Agent soll seine eigenen Regeln unbemerkt ändern können. Deshalb wird im Projekt
entwickelt und getestet, dann **einmal** deployt:

```powershell
cd "$HOME\Python-Projekte\permission-guard"
pwsh -File .\scripts\deploy.ps1          # Tests + Kopie + Hashvergleich
pwsh -File .\scripts\deploy.ps1 -Check   # nur vergleichen
```

```sh
cd "$HOME/Python-Projekte/permission-guard"
./scripts/deploy.sh            # Tests + Kopie + Hashvergleich
./scripts/deploy.sh --check    # nur vergleichen
```

Beide Deploy-Skripte deployen nicht, wenn `node tests/test.mjs`,
`node tests/bench-mcp.mjs` oder `python -m pytest tests -q` fehlschlägt. Der
Deploy meldet/vergleicht Byte-Abweichungen zwischen Quelle und Laufzeit für
die gelisteten Dateien; Windows (`deploy.ps1`) kopiert und vergleicht dabei
auch die versionierte aktive Konfiguration per SHA256, während POSIX
(`deploy.sh`) nur seine FILES- und CODEX_FILES-Listen vergleicht — eine erhaltene, abweichende
Zielkonfiguration wird nicht gemeldet (Ausnahme). Für den Deploy-Aufruf
selbst — `pwsh -File <Projekt>\scripts\deploy.ps1` mit höchstens
`-Check`/`-SkipTests` — fragt der Guard einmal nach, wenn der Skriptinhalt zum
in `src/guard.js` gepinnten SHA256 (`DEPLOY_SCRIPT_SHA256`) passt; er erlaubt
ihn nie. Jede Änderung an `deploy.ps1` braucht den neuen Hash im selben
Änderungssatz, und der erste Deploy danach läuft von Hand, weil der laufende
Guard noch den alten Hash hält. Nicht per Junction oder Symlink verbinden: dann
läge der Guard in einem Ordner mit Schreibfreigabe und die Selbstschutzgrenze
wäre weg.

Nach dem Klonen einmalig die Node-Abhängigkeit aus der Lock-Datei installieren;
ohne sie schlägt das Test-Gate beim Commit fehl:

```powershell
npm ci                  # @opencode/plugin aus package-lock.json
npm run test:index
```

Unter Windows zeigt `$HOME` in Git Bash und WSL auf das Linux-Home, nicht auf das
Windows-Profil. Dort entweder `deploy.ps1` nehmen oder die Ziele setzen:
`PERMISSION_GUARD_TARGET` und `PERMISSION_GUARD_CODEX_TARGET` auf die
Windows-Pfade (`/mnt/c/Users/<name>/...` in WSL, `/c/Users/<name>/...` in Git
Bash).

## Einrichten und starten

Für die lokalen Backends (`systemone`/`chat`) bleibt ohne laufenden
Loopback-Server alles bei `ask`; das produktive `decisions`-Backend braucht
keinen lokalen Server (siehe Update unten). Endpunkt, Modell, Grammatik und
Timeout stehen in `shell-reviewer.config.json`. Windows (`scripts/deploy.ps1`):
Die versionierte `src/shell-reviewer.config.json` wird bei jedem Deploy in die
Laufzeit kopiert — Änderungen dort versionieren und deployen. POSIX
(`scripts/deploy.sh`): Eine vorhandene Zielkonfiguration bleibt erhalten und
wird nicht überschrieben; die Example-Vorlage wird nur kopiert, wenn noch
keine Zielkonfiguration existiert. Die Example-Vorlage ist ein sicheres Muster
(`systemone`, `decisions` deaktiviert), nicht die scharfe Konfiguration.

**Update 16.12.2026 — zwei Modi.** Produktiv-Default ist das `decisions`-Backend
(OpenRouter, fester Endpunkt `/api/v1/decisions`): Kette
`perplexity/pplx-decider-v1.3:free` →
`perplexity/pplx-decider-flash-v1.3:free` → `perplexity/pplx-decider-v1.2` →
`liquid/d1.2` → `ask`. Versandt wird nur redigierte
Struktur (Verb, Schalternamen, Pfad-Rollen PROJECT/TEMP/PROTECTED/OUTSIDE);
MCP-Ebene 3 ist aus, kein lokaler Server ist nötig. Die lokalen Backends
`systemone`/`chat` (nur Loopback, erzwungen) bleiben als manuelle/legacy-Wahl —
die Tabelle unten beschreibt diesen lokalen Modus, und das
`start-reviewer.ps1`-Beispiel unten ist optionaler lokaler Betrieb, keine
Produktivannahme:

| Feld         | Bedeutung                                                                                                |
| ------------ | -------------------------------------------------------------------------------------------------------- |
| `enabled`    | Reviewer ein/aus                                                                                         |
| `baseUrl`    | OpenAI-kompatibler Endpunkt (nur localhost, erzwungen)                                                   |
| `model`      | Modellname: `pplx-decider-flash-v1.3` für `systemone`; im Chat-Weg für Backends mit Pflichtangabe        |
| `apiKeyEnv`  | Name der Umgebungsvariable mit dem Key, nie der Key selbst                                               |
| `timeoutMs`  | Obergrenze, danach `ask`                                                                                 |
| `grammar`    | GBNF; leer nur für Backends, die sie ablehnen                                                            |
| `gitShadow`  | `off` oder `shadow`; im Schattenmodus werden destruktive Git-Formen mit `effect=allow` nur protokolliert |
| `extraRisky` | projektspezifische Muster, die nie freigegeben werden                                                    |

Eine `baseUrl` außerhalb von localhost (Datei oder Umgebung) deaktiviert die
lokalen Backends, statt aufgerufen zu werden; alles bleibt dann bei `ask`.
Diese Loopback-Regel gilt nur für die lokalen Backends — das
`decisions`-Backend nutzt seinen festen Endpunkt oben. `ask` ist eine
Rückfrage, kein Verbot: Wer sie bestätigt, gibt die Aktion frei.

Überschreibbar per Umgebung: `PERMISSION_GUARD_REVIEWER` (`0`/`1`), `_URL`,
`_MODEL`, `_KEY_ENV`, `_TIMEOUT_MS`, `_BACKEND` (`mcpBackend`),
`_SHELL_BACKEND`, `_THRESHOLD` (`mcpThreshold`) und `_SHELL_THRESHOLD`
(`shellThreshold`), `PERMISSION_GUARD_GIT_SHADOW` (`0`/`1` oder `off`/`shadow`),
`PERMISSION_GUARD_GIT_SHADOW_LOG` (Pfad oder `off`).

Die beiden Schwellen-Variablen wirken nur im zulässigen Band 0,5 bis unter 1,0
(`THRESHOLD_BOUNDS` in `src/reviewer.js`); ein Wert außerhalb wird verworfen,
dann gilt die Datei beziehungsweise der Vorgabewert.

**G3-Shield (optional; Code-Default aus, in den versionierten Configs aktiviert).**
Beide versionierten Configs tragen einen `g3`-Block (`enabled: true`,
Loopback-`baseUrl`, Modell `pplx-decider-flash-v1.3`, `threshold: 0,286`,
`timeoutMs: 2000`); ohne Config-Block bleibt der Code-Default aus, und die
Aktivierung wird in Produktion erst nach manuellem Redeploy der Config durch
den Betreiber wirksam. Nur mit `resultShield: annotate` und aktiviertem G3
geht jeder geschützte Textteil — bereinigt, sequentiell — an den lokalen
SystemOne-Endpunkt; ein Treffer ergänzt ein `[g3-verdacht: …]`-Hinweistoken
vor dem `[ud-…]`-Rahmen, und ein Miss bedeutet nicht „sauber“ (das Token ist
nur ein Hinweis; akzeptierter Blindfleck — siehe `SECURITY.md`). Keine
Wahrscheinlichkeit in Text, Audit oder Log. `PERMISSION_GUARD_G3_ENABLED=0`
schaltet für einen Prozess aus, `=1` bei gültigem Block an; jeder ungültige
oder nicht-loopback Block bleibt aus. Der Server muss manuell laufen — G3
startet ihn nie.

**Ablageort.** Gelesen wird die Datei aus dem Ordner neben `reviewer.js`: im
ausgelieferten Plugin also flach im Plugin-Verzeichnis, im Repository unter
`src/`. Eine `shell-reviewer.config.json` im Repo-Root bleibt seit dem Umzug nach
`src/` (21.11.2026) ohne Wirkung — sie wird nicht gefunden, und es gelten still
die Vorgaben. Für Messungen im Repository sind die Umgebungsvariablen deshalb der
verlässlichere Weg: sie greifen unabhängig vom Ablageort.

```powershell
.\scripts\start-reviewer.ps1                       # llama-server, pplx-decider-flash-v1.3 IQ4_XS, Port 8080
.\scripts\start-reviewer.ps1 -ModelPath "D:\…\anderes.gguf" -Port 8081
.\scripts\start-reviewer.ps1 -Cpu -Server "C:\…\llama-server.exe"   # ohne GPU-Offload
.\scripts\start-reviewer.ps1 -Batch 2048 -Ubatch 2048               # kleinerer Stapel
.\scripts\start-reviewer.ps1 -Stop
```

Den Pfad zu `llama-server.exe` löst das Skript in dieser Reihenfolge auf:
`-Server`, dann `LLAMA_CPP_SERVER_EXE`, dann den Eintrag im `PATH`, zuletzt den
eingebauten Standardpfad. Eine gesetzte, aber nicht vorhandene Variable wird
übersprungen. Die beiden Bench-Skripte nutzen dieselbe Reihenfolge. Dauerhaft
für den Benutzer setzen:

```powershell
[Environment]::SetEnvironmentVariable("LLAMA_CPP_SERVER_EXE", "C:\Pfad\zu\llama-server.exe", "User")
```

Der Standardweg nutzt CUDA mit `-ngl all`. `-Cpu` ist für Rechner ohne
NVIDIA-Grafikkarte oder einen reinen CPU-Build gedacht; dort `timeoutMs` auf 8000
setzen, weil eine Entscheidung dann rund 4 s dauert. Warum der Starter
`-b 2048 -ub 2048` übergibt, steht in `METHODOLOGY_de.md` unter „Betriebsdetails".

**Konfiguration wird beim Laden einmal gelesen.** `loadConfig()` läuft in
`setup()`, also einmal pro Plugin-Instanz. Eine Änderung an
`shell-reviewer.config.json` wirkt deshalb **nicht** sofort:

- Ein reiner Neustart des App-Fensters genügt **nicht**. Die Desktop-App
  verbindet sich auf den bereits laufenden `opencode-cli`-Server; der hält die
  Plugin-Instanz und damit die alte Konfiguration.
- Zuverlässig ist ein Datei-Touch auf `src/index.js` oder `src/reviewer.js`: der
  Dateiwatcher lädt das Plugin neu, und im Log erscheint eine neue Zeile
  `setup: base=…`.
- Alternativ alle OpenCode-Prozesse beenden (auch `opencode-cli`) und neu
  starten.

Prüfen lässt sich das im Guard-Log: Zeitstempel der letzten `setup:`-Zeile
gegen die Änderungszeit der Konfigurationsdatei halten.

## Zwei Implementierungen: OpenCode und Codex

Derselbe Schutz existiert zweimal, mit getrenntem Code: das OpenCode-Plugin in
`src/` (Node) und der Codex-Hook `codex_guard.py` (Python). Eine Änderung an der
einen Umsetzung wirkt nicht auf die andere. Codex kennt kein `ask`; sein Hook
kann nur verweigern oder durchlassen und deckt deshalb einen schmalen Katalog
harter Fälle ab, den Rest die Sandbox. Fehler im Hook (unlesbare Eingabe,
innere Ausnahmen) verweigern statt durchzulassen; ein Hook, der gar nicht
startet, ist Entscheidung des Hosts. Beide Seiten lesen dieselben 40 Fälle aus
`tests/shared-cases.jsonl`, damit sie nicht auseinanderlaufen.

Einzelheiten, die gemeinsamen Testfälle und die unterschiedlichen Löschwurzeln
stehen in `METHODOLOGY_de.md` unter „Zwei Implementierungen: OpenCode und Codex".

## Grenzen

- **Kein Sandboxing.** Ein erlaubter Befehl läuft mit deinen Rechten. Das Plugin
  entscheidet nur über Ort und Art des Zugriffs — es isoliert nichts.
- **Modellabhängige Polarität.** Ein neues Modell kann `Ja` und `Nein`
  vertauschen (bei `Jev-Style-Qwen3.5-2B` beobachtet). Der Smoke-Test erkennt
  das daran, dass die Freigabefälle auf `ask` fallen.
- **Ein Modellurteil ist keine Garantie.** Deshalb die statische Liste davor und
  `ask` als Default in allen Zweifelsfällen.
- **Pfadprüfung ist Textanalyse.** Ein Befehl, der seinen Zielpfad erst zur
  Laufzeit berechnet und nicht sicher auflösbar ist (`Join-Path` mit unbekanntem
  Teil, Schleifenvariable), wird `deny`.
- **`python` und `node` laufen nur innerhalb der Freigaben**, sonst `ask`.
  Interpreter führen beliebigen Code aus. Ein Skript hinter `pwsh -File` wird
  erst erlaubt, wenn sein Inhalt gelesen und bewertet wurde; eine nicht lesbare
  Datei bleibt `ask`.
- **Ein `cd` in ein anderes Laufwerk** macht relative Ziele unklar → `deny`.
- **Das Entscheidungsmodell hat ein Stapellimit, keine Zeichengrenze.** Zu lange
  Anfragen beantwortet der Server mit einem Fehler, den der Guard für diesen
  Aufruf zu `deny` macht.
- **Der Guard sieht nur, was OpenCode fragt.** Eine `deny`-Regel in
  `opencode.jsonc` ist belastbar und wird nicht umgangen — belegt am 21.11.2026:
  Nach Einbau von `{ "action": "edit", "resource": "~/.config/opencode/*",
  "effect": "deny" }` verweigerte der Agent den Schreibzugriff auf dieselbe
  Datei, die er kurz zuvor noch ändern konnte. Eine `allow`-Regel erzeugt
  dagegen **keine Spur im Guard-Log**: Der Hook entscheidet und protokolliert
  nur, wenn die statische Regel `ask` ergibt. Gespeicherte Freigaben („Allow
  always") wandeln `ask` in `allow` um, bevor der Hook gefragt wird. Wer
  mitlesen will, braucht deshalb Regeln, die nicht still erlauben —
  `external_directory` auf `ask` ist der Schalter dafür.

## Selbst prüfen

```powershell
node tests/test.mjs                  # 1304 Unit-Tests, Klassifizierer und Reviewer
node tests/test-wiring.mjs           # Fake-git: deny verhindert Ausführung
node tests/test-index.mjs            # Plugin-Verdrahtung, Fake-OpenCode
node tests/bench-mcp.mjs             # 54 feste MCP-Fälle, 31 davon Verbote
node tests/smoke-reviewer.mjs        # 9 Fälle gegen die laufende Konfiguration
python -m pytest tests -q           # Codex-Guard
python -m ruff check .              # Python-Lint
python -m pyright                   # Python-Typprüfung
```

Die CI pinnt jede Action auf einen vollen Commit-SHA und setzt
`persist-credentials: false`. In diesem Repository und im Template sind
`zizmor` und `dependency-review` zusätzlich zur Testmatrix Required Checks; das
Ruleset verlangt einen Pull Request mit 0 Approvals.

Die Codex-Guard-Tests nutzen eine repo-lokale `tests/conftest.py`-Fixture
statt des `tmp_path` von Pytest (die Codex-Windows-Sandbox kommt mit den
`0o700`-Temp-Verzeichnissen von Pytest nicht zurecht). Die Artefakte landen
im git-ignorierten `tests/artifacts/`. Die Konvention steht in `AGENTS.md`
und `docs/adr/0003-tmp-path-workaround-codex-sandbox.md`.

`node src/replay.mjs` spielt die Befehle aus `opencode.log` gegen den
Klassifizierer und zeigt, wie viele ohne Rückfrage laufen; `node src/analyze.mjs`
zerlegt die verbliebenen Rückfragen nach Ursache.

`%TEMP%\opencode-permission-guard[-<uid>]\guard.log` hält eine Zeile je
Entscheidung. Befehlstexte werden nie roh gespeichert, sondern nur als
`<Name>#<Hash>`; Verzeichnis und Datei sind auf POSIX privat (0700/0600).

## Weiterlesen

| Datei                                     | Inhalt                                                              |
| ----------------------------------------- | ------------------------------------------------------------------- |
| `METHODOLOGY_de.md`                       | Regelwerk im Detail, Entscheidungsmodell, MCP-Urteil, Messverfahren |
| `CHANGELOG.md`                            | dateiweise Änderungen                                               |
| `docs/adr/0002-reviewer-und-sandbox.md`   | Reviewer und Sandbox im Vergleich                                   |
| `docs/opencode.permissions.example.jsonc` | Auszug der statischen Regeln, die mit dem Guard zusammenspielen     |
