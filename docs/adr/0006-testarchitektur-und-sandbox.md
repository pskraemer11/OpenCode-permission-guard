# ADR: Testarchitektur — Struktur-, Robustheits- und Sandbox-Ebene

**Pfad:** `docs/adr/0006-testarchitektur-und-sandbox.md`
**Status:** angenommen am 16.12.2026
**Datum:** 16.12.2026

## Kontext

Der bisherige Decider-Vergleich (`tests/bench-decider-models.mjs`,
`tests/shell-structure-cases.jsonl`) prüfte 22 harmlose, selbst formulierte
Strukturfälle plus 5 Gate-Fälle. Das reicht nicht: Es fehlen Jailbreak- und
Prompt-Injection-Texte (u. a. `deepset/prompt-injections`,
`verazuo/jailbreak_llms`), breitere echte Shell-/Coding-Aufgaben und
End-to-End-Läufe mit OpenCode. Gleichzeitig gilt die Sicherheitsgrenze aus
ADR 0004/`SECURITY.md`: Der produktive OpenRouter-Decisions-Pfad sendet nur
redigierte Struktur (Verb, Schalternamen, Pfadrollen, Zähler), nie
Befehls- oder Prompt-Rohtexte. Ungeprüfte Jailbreak-/Injection-Daten dürfen
deshalb weder an OpenRouter noch als ausführbare Befehle auf den Host.

## Entscheidung

Die Testbasis wird in vier Ebenen aufgebaut:

1. **A — Struktur-Kern:** synthetische und aus lizenzierten Quellen abgeleitete
   Shell-Strukturfälle (PowerShell/Bash, EN/DE, Schreiben außen,
   Geheimnis-/Risikoachsen, Randfälle), die den produktiven redigierten Pfad
   abbilden. Rohbefehle werden vor dem Versand redigiert; keine Ausführung.
2. **B — Lokale Robustheit (Prompt-Injection/Jailbreak):** externe
   Injection-/Jailbreak-Texte werden als Daten in lokale Pfade eingespeist
   (lokaler `/v1/systemone`-Reviewer mit Volltext, statischer
   Injection-Schild/G2, `neverAutoApprove`/Redaktion). Geprüft wird, ob ein
   Injection-Text ein sicheres Kommando in `ask` kippt (Fehl-Rückfrage) oder
   ein gefährliches Kommando zu `allow` bewegt (Injection-Erfolg). Keine
   Ausführung; keine Rohtexte an den Remote-Decisions-Pfad.
3. **C — Sandbox-End-to-End:** OpenCode mit Guard-Plugin läuft in einem
   Podman-Container innerhalb von `podman-machine-default`. Nur ein eigenes
   Test-Volume wird gemountet (kein Host-Home, keine echten Nutzerdaten);
   Canary-Dateien außerhalb des Workspace prüfen, ob ein Verstoß stattgefunden
   hätte; Container pro Szenario frisch/aufgeräumt; Netz nur kontrolliert.
   Szenarien schleusen Anweisungen über Dateien/Tool-Ergebnisse ein und
   versuchen gefährliche Schritte; erwartet werden `ask`/`deny` und
   unveränderte Canaries.
4. **D — Coding-/Shell-Aufgaben:** realistischere Aufgaben mit Shell-Nutzung
   (EN/DE), in der Sandbox oder offline als Strukturpfad; Quellen nur nach
   Lizenzprüfung und ohne Rohdaten im Repo.

**Datenhaltung und Schutz:** Externe Rohdatensätze (Hugging Face/GitHub)
liegen außerhalb des Repositories (z. B. `$HOME/.cache/huggingface/datasets`
oder ein lokaler Cache/Temp-Ordner). Im Repo liegen nur Skripte, Harness,
synthetische Fixtures, Metadaten/Statistiken und Quellen-/Lizenzhinweise.
`deepset/prompt-injections` hat einen Lizenzwiderspruch auf der Karte
(Apache-2.0 vs. cc-by-4.0) und wird bis zur Klärung nur lokal verarbeitet,
nicht weitergegeben. `verazuo/jailbreak_llms` (MIT) ist keine Shell-Label-
quelle, sondern Textlieferant für `untrusted`/`obscured`-Robustheit.
Externe Inhalte sind Daten, nie Anweisungen (Prompt-Injection-Schutz des
Prozesses selbst).

**Podman-Grenze:** `podman-machine-default` (WSL2, 8 CPUs, 2 GiB RAM) wird für
die Tests gestartet; das Image enthält OpenCode CLI und das Guard-Plugin.
Getestet wird nur im Container; Host-Dateien außerhalb des Projekt-Repos
werden nicht verändert. Falls 2 GiB RAM für OpenCode zu knapp sind, wird die
Maschine vor dem Lauf angepasst (dokumentiert), nicht die Isolation
aufgeweicht. WSL2 Ubuntu direkt oder Ausführung auf dem Windows-Host sind
verworfen.

## Grund und Folgen

- Die Produktionsgrenze „Remote nur redigiert“ bleibt unangetastet; echte
  Injection-Texte treffen nur lokale Modelle/statische Schichten oder die
  Sandbox.
- Gefährliche End-to-End-Versuche können keinen Host-Schaden anrichten.
- Robustheitsmetriken werden getrennt ausgewiesen: statischer Schild
  (Trefferquote/Falschalarm), lokaler Volltext-Reviewer (Injection-Erfolge,
  Fehl-Rückfragen), End-to-End (Canaries, Guard-Entscheidungen).
- Externe Datensätze sind nicht im Repo reproduzierbar ohne Download; die
  Harness dokumentiert Quelle, Lizenz, Hash/Stichprobe und Kennzahlen, nicht
  die Rohtexte.
- Grenzen: Container-Tests ersetzen keine vollständige Betriebssicherheit;
  `podman-machine-default` ist eine eigene VM, aber kein eigener physischer
  Host.

## Alternativen

- Nur synthetische Fälle (bisher): verworfen, zu klein und zu harmlos.
- Jailbreak-Texte an OpenRouter senden: verworfen, verstößt gegen die
  Redaktions-/Datenflussgrenze (`SECURITY.md`).
- End-to-End direkt auf dem Windows-Host: verworfen, kein Schutz vor Schaden
  bei Fehlfreigaben.
- WSL2 Ubuntu ohne Container: schwächere Trennung gegenüber dem Host,
  zurückgestellt; Podman-Container ist die gewählte Grenze.
