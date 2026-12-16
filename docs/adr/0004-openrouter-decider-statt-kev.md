# ADR: OpenRouter-Decider statt lokalem Kev

**Pfad:** `docs/adr/0004-openrouter-decider-statt-kev.md`
**Status:** angenommen am 16.12.2026
**Datum:** 16.12.2026

## Kontext

Der lokale Reviewer (Kev-4B, `llama-server` auf Port 8080) sollte durch
einen Online-Decider ersetzt werden, ohne dass Originalpfade, Befehls-
literale oder Inhalte remote gelangen.

## Entscheidung

Produktiv läuft die feste Kette `perplexity/pplx-decider-v1.3:free` →
`perplexity/pplx-decider-flash-v1.3:free` → `perplexity/pplx-decider-v1.2` →
`liquid/d1.2` → `ask` gegen den festen Endpunkt `/api/v1/decisions`; Paid-Positionen laufen
nur nach technischer Erschöpfung der Free-Kette, Formfehler im Free-Urteil
führen zu `ask` ohne Paid-Versuch. Die Grenze von 0,001 USD ist nur eine
nachträgliche Akzeptanzgrenze für Paid-Urteile; die wirksame
Ausgabenbremse ist das Key-Limit des Betreibers. Remote läuft nur die Shell
(MCP-Level-3 aus); Kev und Watchdog sind stillgelegt.

## Grund und Folgen

Fail-closed bleibt erhalten und ein Paid-Call kostet typischerweise rund
1e-5 USD. Der lokale Betrieb (`systemone`/`chat`, Loopback-only) bleibt
als manuelle Option erhalten. Die Entscheidung ist schwer umkehrbar, weil
die Redaktions- und Endpunktgrenze (`SECURITY.md`) sonst neu zu begründen
wäre.
