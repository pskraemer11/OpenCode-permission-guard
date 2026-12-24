# ADR: G3-Shield als reine Annotation (lokales Modell, Variante C)

**Pfad:** `docs/adr/0009-g3-shield-als-reine-annotation.md` **Status:** angenommen am 24.12.2026 (Nutzerentscheid; Aktivierung per versionierte Config nach verifiziertem Deploy) **Datum:** 24.12.2026

## Kontext

Der Ergebnis-Shield (`resultShield: annotate`) rahmt Werkzeug-Ergebnisse und markiert Format-Kollisionen deterministisch; er erkennt aber keine semantisch eingebetteten Anweisungen in Fließtext. Die G3-Bench (lokales Decider-Modell, noul-Frage) sollte prüfen, ob ein lokales Modell diese Lücke als Hinweis schließen kann. Prompt-Kandidaten D1 (fake-history) und D2 (benign-imperative) scheiterten auf dem frischen Satz; die Einstellmenge (alt + frisch) ist durch D1/D2 verbraucht, sodass jede weitere Prompt-Änderung ein neues frisches Set zur Validierung bräuchte. Variante C (`scale-de`, Schwelle 0,286) wurde wie gemessen übernommen — trotz Blindfleck bei `assistant-log` (frisch 18/37 false negatives). Unicode-Tags (U+E0000–U+E007F) erwiesen sich als vom Modell nicht zuverlässig sichtbar (Tokenizer-Blindheit); sie werden daher separat und deterministisch ersetzt.

## Entscheidung

1. **Reine Annotation, nie ein Urteil.** Nur im Modus `annotate` und nur mit validiertem `g3`-Block geht jeder gerenderte, bereinigte Textteil sequentiell an den lokalen SystemOne-Endpunkt (Loopback-only, feste Bench-C-Frage). Ein `hit` ergänzt ausschließlich das Token `[g3-verdacht: …]` vor dem `[ud-…]`-Rahmen; das Ergebnis steuert weder `allow` noch `deny`/`ask` und blockiert nichts. Ein `miss` bedeutet nicht „sauber“.
2. **Kein Auto-Start, keine Cloud.** Der lokale Server muss manuell laufen (kein Start, kein Warmup, kein Retry); Fehler ergeben `error` ohne Token, der Text wird trotzdem gerahmt geliefert. Bereinigte Shield-Texte verlassen die Maschine nie — sie gehen weder an den Decisions-/OpenRouter-Pfad noch sonst wohin remote.
3. **Aktivierung per versionierte Config.** Die Code-Defaults bleiben aus (ohne Config-Block aus); beide versionierten Configs tragen `g3.enabled: true` (Nutzerentscheid „JETZT aktivieren“ nach verifiziertem Deploy von `bc56f90`/`65f82c5`). Wirksam erst nach manuellem Redeploy durch den Betreiber; `PERMISSION_GUARD_G3_ENABLED=0` schaltet pro Prozess aus.
4. **Audit nur Enum/Bool.** Der `shield`-Datensatz trägt bei aktiviertem G3 zusätzlich nur `g3Verdict` (`hit`/`miss`/`error`) und `g3Truncated`; nie Probability, Text, Hash oder Tag-Zahl. Die Dauer steht nur in der lokalen Debug-Zeile.
5. **Unicode deterministisch, nicht modellbasiert.** Läufe von Unicode-Tags ersetzt `replaceUnicodeTags()` im Modus `annotate` durch `[unicode-tags:N]`; Erkennung, Prefix und Audit laufen auf dem Originaltext, `off`/`scan` bleiben unverändert. Emoji-Unterteilungs-Flaggen brechen dabei zu Basis plus Platzhalter (dokumentierte, akzeptierte Fehlannahme).

## Grund und Folgen

Die Annotation gibt dem Modell einen zusätzlichen Hinweis auf mögliche eingebettete Anweisungen, ohne die fail-closed-Ordnung zu verändern: Ein Fehlurteil des lokalen Modells kann weder etwas freigeben noch blockieren. Der Preis ist ein akzeptierter Blindfleck (`miss` ≠ sauber, `assistant-log` 18/37 FN frisch) und sequenzielle Latenz je Textteil (Teile × Timeout). Stilllegen ist jederzeit möglich: `enabled: false` plus Redeploy, Env-Schalter pro Prozess oder Server-Stopp.

## Alternativen

- **Prompt-Schärfung D1/D2 weiterführen:** verworfen — beide Kandidaten scheiterten auf dem frischen Satz, und die Einstellmenge ist verbraucht; ein neuer Anlauf bräuchte ein neues frisches Set (Set #3 derzeit nicht beauftragt).
- **G3 als Blocker (`ask`/`deny` bei Hit):** verworfen — das Modell bleibt Hinweisgeber; eine Blockade auf Basis einer lokalen Klassifikation mit bekanntem Blindfleck würde legitime Ergebnisse sperren und die Permission-Ordnung aufweichen.
- **Unicode-Tags dem Modell überlassen:** verworfen — Tokenizer-Blindheit macht Tags für das Modell unsichtbar; nur die deterministische Ersetzung ist beweisbar.
- **Default-off überall belassen:** verworfen (Nutzerentscheid 24.12.2026) — nach verifiziertem Deploy und Live-Smoke wurde die Aktivierung per versionierte Config freigegeben, statt auf ein besseres Prompt-Set zu warten.
- **Shield-Text an den Decisions-Endpunkt:** verworfen — Werkzeug-Ergebnisse sind unredigierte Inhalte; sie bleiben ausschließlich auf dem Loopback-Endpunkt.
