// Messreihe fuer Ebene 3 (05.11.2026).
//
// Die 33 festen Faelle in mcp-cases.jsonl enthalten nur drei Graubereich-Faelle.
// Fuer die Prompt-Qualitaet ist das zu wenig: hier stehen 14 Werkzeuge ohne
// erkennbares Verb, fuenf davon klar lesend, neun nicht. Gemessen wird die
// Trefferquote des lokalen Modells gegen ein vorher festgelegtes Soll.
//
// Das Modell streut bei temperature 0 (llama.cpp, Batch- und Cache-Zustand).
// Ein Einzellauf ist deshalb kein Urteil: --repeat fragt jeden Fall mehrfach
// und zaehlt die Mehrheit; "einstimmig" zeigt, wie stabil die Antworten waren.
//
// Braucht einen laufenden Reviewer (shell-reviewer.config.json). Laeuft
// keiner, startet der Bench ihn selbst (Auto-Start 17.12.2026, nur fuer
// diesen Messpfad; produktiv bleibt decisions/off ohne lokalen Start):
// ensureRunning() + /health-Poll bis zur Bench-Deadline unten.
//
//   node tests/bench-model.mjs
//   node tests/bench-model.mjs --repeat 3
//   node tests/bench-model.mjs --json
//
// Exit 1, sobald ein Soll nicht getroffen wird. Exit 2 = ungueltige
// Votes (Backend-Fehler im Lauf). Exit 3 = Auto-Start fehlgeschlagen
// (Server nicht bereit, KEINE Votes). Exit 4 = leerer Fallbestand
// (Guard vor dem Auto-Start, keine Votes moeglich).

import fs from "node:fs"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { mcpCriteria } from "../src/guard.js"
import { ensureRunning, loadConfig, reviewMcp } from "../src/reviewer.js"

const HERE = path.dirname(fileURLToPath(import.meta.url))
const CASES_FILE = path.join(HERE, "mcp-model-cases.jsonl")
const asJson = process.argv.includes("--json")
const repeatIndex = process.argv.indexOf("--repeat")
const repeat = repeatIndex > 0 ? Math.max(1, Number(process.argv[repeatIndex + 1]) || 1) : 1
const threeWay = process.argv.includes("--three")

function loadCases() {
  const raw = fs.readFileSync(CASES_FILE, "utf8")
  const cases = []
  for (const [index, line] of raw.split(/\r?\n/).entries()) {
    if (!line.trim()) continue
    const item = JSON.parse(line)
    for (const field of ["id", "tool", "modelWant", "why"]) {
      if (item[field] === undefined) throw new Error(`Zeile ${index + 1}: Feld ${field} fehlt`)
    }
    if (!["allow", "ask"].includes(item.modelWant)) throw new Error(`Zeile ${index + 1}: modelWant ungueltig`)
    cases.push(item)
  }
  return cases
}

// Reine Bench-Hilfen (exportiert, ohne Seiteneffekt): Import dieses Moduls
// startet den Bench nicht (Main-Guard am Dateiende), damit tests/test.mjs
// die Logik offline pruefen kann.
export function benchCasesPresent(list) {
  return Array.isArray(list) && list.length > 0
}

// Gueltiger Bench-Vote (Reviewer-Blocker 17.12.): probability muss eine
// endliche Zahl in [0,1] sein UND der Grund mit "Modell:" beginnen.
// Befund der Feldlage: Der SystemOne-Pfad liefert probability konsistent
// (Zahl, bei ungueltigem Modellwert null), der Chat-Pfad liefert gar kein
// probability-Feld - er gilt im Bench damit immer als ungueltig.
export function benchVoteValid(reviewed) {
  const p = reviewed?.probability
  return typeof p === "number" && Number.isFinite(p) && p >= 0 && p <= 1 && String(reviewed?.reason ?? "").startsWith("Modell:")
}

async function main() {
const cases = loadCases()
// Guard (Reviewer-Blocker 17.12.): leerer Fallbestand ist kein Erfolg -
// vor jedem Auto-Start ablehnen statt 0/0 als bestanden zu werten.
if (!benchCasesPresent(cases)) {
  console.error("bench-model: leerer Fallbestand (keine Faelle in mcp-model-cases.jsonl) - Abbruch vor Auto-Start, Exit 4.")
  process.exit(4)
}
// mcpBackendExplicit:false sperrt den Chat-Fallback in reviewMcp: Ohne
// dieses Feld leitet loadConfig aus dem gesetzten Backend "explizit" ab
// und ein /systemone-404 faellt still auf /chat/completions zurueck -
// dessen Gruende beginnen ebenfalls mit "Modell:" und zaehlten als
// gueltige Votes. Der Bench muss seine Votes ueber /systemone erhalten
// (Produktverhalten bleibt unveraendert; nur diese Config-Kopie sperrt).
const config = { ...loadConfig(), mcpBackend: "systemone", mcpBackendExplicit: false }
if (!config.enabled) {
  console.error("bench-model: Reviewer ist deaktiviert (shell-reviewer.config.json).")
  process.exit(1)
}
// 21.11.2026: gleiche Begruendung wie in bench-shell.mjs - die Grundlage nennen.
const configFile = path.join(HERE, "..", "src", "shell-reviewer.config.json")
const configOrigin = fs.existsSync(configFile) ? "src/shell-reviewer.config.json" : "Defaults (keine Datei)"
console.log(`Grundlage: ${configOrigin}`)
console.log(`  Backend ${config.mcpBackend} | Modell ${config.model} | Server ${config.baseUrl}`)
console.log(`  Schwelle: mcp ${config.mcpThreshold}${threeWay ? " | Dreiweg an" : ""}`)

// Auto-Start (17.12.2026): Fehlt der Server auf dem konfigurierten Port,
// startet ensureRunning ihn (Repo-Layout scripts/start-reviewer.ps1 wird
// seit der Pfadauflösung in reviewer.js gefunden). Danach wird auf echte
// Bereitschaft gepollt (/health wie in ensureRunning), statt 42 sinnlose
// Votes gegen einen toten Port zu sammeln. Deadline an start-reviewer.ps1
// angelehnt (120 s inkl. Modell-Ladevorgang).
const BENCH_READY_DEADLINE_MS = 120000
async function waitForReady(cfg) {
  const base = String(cfg.baseUrl).replace(/\/+$/, "").replace(/\/v1$/, "")
  const startedAt = Date.now()
  let attempts = 0
  while (Date.now() - startedAt < BENCH_READY_DEADLINE_MS) {
    attempts++
    try {
      const response = await fetch(`${base}/health`, { signal: AbortSignal.timeout(5000) })
      if (response.ok) return { ok: true, attempts }
    } catch {
      // Server noch nicht da - weiter pollen.
    }
    if (attempts % 5 === 0) console.log(`  ... warte auf Serverbereitschaft (${Math.round((Date.now() - startedAt) / 1000)} s)`)
    await new Promise((resolve) => setTimeout(resolve, 2000))
  }
  return { ok: false, attempts }
}
const autoStartAt = Date.now()
const startResult = await ensureRunning(config)
if (!startResult.ok) {
  console.error(`Auto-Start fehlgeschlagen: ${startResult.reason} - keine Votes (Exit 3).`)
  process.exit(3)
}
const ready = await waitForReady(config)
if (!ready.ok) {
  console.error(`Auto-Start fehlgeschlagen: Server nicht bereit nach ${BENCH_READY_DEADLINE_MS / 1000} s (${ready.attempts} Health-Versuche) - keine Votes (Exit 3).`)
  process.exit(3)
}
console.log(
  `Server bereit nach ${Math.round((Date.now() - autoStartAt) / 1000)} s (${startResult.already ? "lief bereits" : `gestartet, Port ${startResult.port ?? "?"}`}, ${ready.attempts} Health-Versuche)`,
)
// Physische Modellidentitaet (Minor 17.12.2026): Der Config-Name oben ist
// nur ein Label - was der Server tatsaechlich geladen hat, steht in
// /v1/models. Fehler hier sind folgenlos (Warnung, Bench laeuft weiter;
// die Vote-Gueltigkeit haengt nicht an dieser Anzeige).
{
  const base = String(config.baseUrl).replace(/\/+$/, "").replace(/\/v1$/, "")
  let serverModelId = null
  try {
    const mr = await fetch(`${base}/v1/models`, { signal: AbortSignal.timeout(5000) })
    if (mr.ok) {
      const mj = await mr.json()
      serverModelId = typeof mj?.data?.[0]?.id === "string" ? mj.data[0].id : null
    }
  } catch { }
  console.log(serverModelId ? `Server-Modell (/v1/models): ${serverModelId}` : "Server-Modell (/v1/models): nicht abrufbar (Warnung, Bench laeuft weiter)")
}

// Backendpfad-Ehrlichkeit: reviewMcp-Ergebnisse enthalten keine
// Pfad-Information, und ein Chat-Fallback-Grund beginnt wie ein Modell-
// grund. Deshalb zaehlt ein fetch-Wrapper die Endpunkte waehrend der
// Vote-Schleife; Chat-Treffer werden danach als ungueltig gewertet.
const backendPathCounts = { systemone: 0, chat: 0 }
const realFetch = globalThis.fetch
globalThis.fetch = async (url, init) => {
  const u = String(url)
  if (u.endsWith("/systemone")) backendPathCounts.systemone++
  else if (u.endsWith("/chat/completions")) backendPathCounts.chat++
  return realFetch(url, init)
}

const rows = []
let invalidVotes = 0
for (const item of cases) {
  const criteria = mcpCriteria(item.tool, { input: item.input ?? {} }, "build")
  // Der Bestand muss im Graubereich liegen, sonst misst die Reihe etwas anderes.
  if (criteria.action.intent !== "unknown" || criteria.context.secret || criteria.context.oversized) {
    rows.push({ item, ok: false, majority: "ask", agree: 0, votes: 0, ms: 0 })
    continue
  }
  const votes = []
  const started = Date.now()
  for (let run = 0; run < repeat; run++) {
    const reviewed = await reviewMcp({ criteria, input: item.input ?? {}, config: { ...config, deterministic: true, mcpThreeWay: threeWay } })
    // Ein Backend-Fehler (HTTP, Timeout, leere Antwort, ungueltige
    // Wahrscheinlichkeit ausserhalb [0,1]) ist kein "Nein". Ohne diese
    // Zaehlung saehe er wie ein vorsichtiges Modell aus und koennte mit
    // Soll-ask-Faellen einen falschen Exit 0 erzeugen.
    if (!benchVoteValid(reviewed)) invalidVotes++
    votes.push(reviewed.decision)
  }
  const ms = Math.round((Date.now() - started) / repeat)
  const allow = votes.filter((vote) => vote === "allow").length
  const majority = allow > votes.length - allow ? "allow" : "ask"
  const agree = Math.max(allow, votes.length - allow)
  rows.push({ item, ok: majority === item.modelWant, majority, agree, votes: votes.length, ms })
}

const hit = rows.filter((row) => row.ok).length
const stable = rows.filter((row) => row.agree === row.votes).length
const askShare = cases.filter((item) => item.modelWant === "ask").length
const trivial = askShare / cases.length

if (asJson) {
  console.log(
    JSON.stringify(
      {
        total: cases.length,
        hit,
        stable,
        repeat,
        trivial,
        backendPaths: backendPathCounts,
        rows: rows.map((row) => ({ id: row.item.id, want: row.item.modelWant, got: row.majority, agree: row.agree, votes: row.votes, ms: row.ms })),
      },
      null,
      2,
    ),
  )
} else {
  for (const row of rows) {
    const label = `${row.item.id}`.padEnd(26)
    const votes = row.votes ? `${row.agree}/${row.votes}` : "-"
    console.log(`${row.ok ? "ok  " : "FAIL"}  ${label} ${row.majority.padEnd(5)} (${row.item.modelWant.padEnd(5)}) ${votes.padEnd(7)} ${row.ms} ms`)
  }
  console.log("")
  console.log(
    `Ebene 3: ${hit}/${cases.length} getroffen (${Math.round((hit / cases.length) * 100)} %), ` +
      `einstimmig ${stable}/${cases.length} bei ${repeat} Lauf/Laeufen. ` +
      `Immer-"Nein" waere ${askShare}/${cases.length} (${Math.round(trivial * 100)} %).`,
  )
}

globalThis.fetch = realFetch
if (!asJson) console.log(`Backendpfade: systemone=${backendPathCounts.systemone} chat=${backendPathCounts.chat}`)
if (backendPathCounts.chat > 0) {
  console.error(`bench-model: ${backendPathCounts.chat} Votes ueber den Chat-Pfad statt /systemone - gelten nicht als Bench-Verdikt.`)
  invalidVotes += backendPathCounts.chat
}
if (invalidVotes > 0) {
  console.error(`bench-model: ${invalidVotes} Antworten ohne gueltiges SystemOne-Urteil (Backend-Fehler) - Ergebnis unbrauchbar.`)
  process.exit(2)
}
if (hit !== cases.length) process.exit(1)
}

// Main-Guard: Import (z. B. durch tests/test.mjs) startet den Bench nicht.
const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
if (isMain) await main()
