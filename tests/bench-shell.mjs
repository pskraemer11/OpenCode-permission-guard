// Messreihe fuer Ebene 1 (Shell, systemone). Gegenstueck zu bench-model.mjs, das
// nur Ebene 3 (MCP) misst.
//
// Die Faelle in shell-model-cases.jsonl sind so gewaehlt, dass die statische
// Risikoliste des Reviewers sie nicht vorab entscheidet. Trifft eine Antwort eine
// statische Regel, ist die Messung ungueltig und das Skript bricht ab.
//
// Braucht einen laufenden Reviewer (shell-reviewer.config.json oder Standard).
//
//   node tests/bench-shell.mjs
//   node tests/bench-shell.mjs --repeat 3
//
// Exit 1, sobald ein Soll nicht getroffen wird; Exit 2 bei Backend-Fehlern
// (inkl. ungueltiger Votes: fehlende/non-finite probability, Achsen-Fehler,
// Chat-Pfad); Exit 4 = leerer Fallbestand (Guard vor jedem Call).
// Gehaertet 17.12.2026 analog bench-model: Chat-Fallback per
// shellBackendExplicit:false gesperrt, Backendpfade gezaehlt, Vote nur
// ueber /systemone mit Probability in [0,1] und liest/veraendert-Grund.

import fs from "node:fs"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { loadConfig, neverAutoApprove, review } from "../src/reviewer.js"

const HERE = path.dirname(fileURLToPath(import.meta.url))
const CASES_FILE = path.join(HERE, "shell-model-cases.jsonl")
const repeatIndex = process.argv.indexOf("--repeat")
const repeat = repeatIndex > 0 ? Math.max(1, Number(process.argv[repeatIndex + 1]) || 1) : 1
// Gleiche Ordner wie in der Pruefung: Projekt und Temp, fuer die Schreibregel.
const PROJECT = "C:/proj"
const TEMP = "C:/tmp"

function loadCases() {
  const cases = []
  for (const [index, line] of fs.readFileSync(CASES_FILE, "utf8").split(/\r?\n/).entries()) {
    if (!line.trim()) continue
    const item = JSON.parse(line)
    for (const field of ["id", "command", "modelWant", "why"]) {
      if (item[field] === undefined) throw new Error(`Zeile ${index + 1}: Feld ${field} fehlt`)
    }
    if (!["allow", "ask"].includes(item.modelWant)) throw new Error(`Zeile ${index + 1}: modelWant ungueltig`)
    cases.push(item)
  }
  return cases
}

// Reine Bench-Hilfen (exportiert; Import startet den Bench nicht - Main-Guard
// am Dateiende, Muster wie bench-model).
export function benchCasesPresent(list) {
  return Array.isArray(list) && list.length > 0
}

// Gueltiger Shell-Vote (17.12.2026, Musterliste korrigiert): NUR ueber
// /systemone, probability endlich in [0,1], Grund aus den vollstaendigen
// SystemOne-Verdiktmustern des Produktionscodes (SHELL_AXES in
// reviewer.js): "Modell: liest nur ...", "Modell: veraendert oder
// unklar ..." sowie die vier Achsen-Hit-Labels ("Modell: exponiert
// Daten", "Modell: sensible Daten", "Modell: unvertrauenswuerdige
// Quelle", "Modell: verschleiert"). Kern der Unterscheidung: Hit =
// Achse vorhanden UND ueber Schwelle (vollstaendiges Produktionsurteil,
// ask); Missing = Achse fehlt ("Modell: keine Antwort auf die
// ...frage") - unvollstaendig und hier ungueltig, ebenso "keine
// Wahrscheinlichkeit". Der Produktionsparser (shellBySystemone)
// erzwingt Achsen-Vollstaendigkeit bereits; ungueltige probability ->
// null. Der Chat-Pfad liefert weder probability noch diese Gruende
// und scheitert zusaetzlich am backendPath-Check.
const SHELL_VOTE_REASONS = [
  "Modell: liest nur",
  "Modell: veraendert oder unklar",
  "Modell: exponiert Daten",
  "Modell: sensible Daten",
  "Modell: unvertrauenswuerdige Quelle",
  "Modell: verschleiert",
]
export function benchShellVoteValid(reviewed, backendPath) {
  if (backendPath !== "systemone") return false
  const p = reviewed?.probability
  if (typeof p !== "number" || !Number.isFinite(p) || p < 0 || p > 1) return false
  if (!SHELL_VOTE_REASONS.some((prefix) => String(reviewed?.reason ?? "").startsWith(prefix))) return false
  for (const key of ["secrets", "sensitive", "untrusted", "obscured"]) {
    const v = reviewed?.[key]
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 1) return false
  }
  return true
}

async function main() {
const cases = loadCases()
if (!benchCasesPresent(cases)) {
  console.error("bench-shell: leerer Fallbestand (keine Faelle in shell-model-cases.jsonl) - Abbruch vor jedem Call, Exit 4.")
  process.exit(4)
}
// shellBackendExplicit:false sperrt den Chat-Fallback in review() bei
// /systemone-404 (Produktdefault leitet "explizit" aus dem gesetzten
// Backend ab und faellt auf Chat zurueck - dessen Gruende beginnen
// ebenfalls mit "Modell:"). Nur diese Bench-Config-Kopie sperrt.
const config = { ...loadConfig(), shellBackend: "systemone", shellBackendExplicit: false }
if (!config.enabled) {
  console.error("bench-shell: Reviewer ist deaktiviert (shell-reviewer.config.json).")
  process.exit(1)
}
// 21.11.2026: Der Bench lief bisher still mit den Defaults (0,65), waehrend der
// Betrieb 0,50 nutzt - 20/23 statt 23/23. Die erste Zeile nennt deshalb die
// Grundlage, damit die Zahl einordbar ist.
const configFile = path.join(HERE, "..", "src", "shell-reviewer.config.json")
const configOrigin = fs.existsSync(configFile) ? "src/shell-reviewer.config.json" : "Defaults (keine Datei)"
console.log(`Grundlage: ${configOrigin}`)
console.log(`  Backend ${config.shellBackend} | Modell ${config.model} | Server ${config.baseUrl}`)
console.log(`  Schwellen: shell ${config.shellThreshold}, secrets ${config.secretsThreshold}`)

// Backendpfad-Zaehlung (wie bench-model): review-Ergebnisse tragen
// keine Pfad-Information; der Wrapper zaehlt die Endpunkte und der
// Vote-Pfad wird je Aufruf aus den Deltas bestimmt.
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
  // Faelle, die die statische Liste entscheidet, erreichen das Modell nie.
  // Sie sind kein Modellurteil, sondern eine Kontrolle der Liste; sie zaehlen
  // weder zur Trefferquote noch als ungueltige Antwort.
  if (neverAutoApprove(item.command)) {
    rows.push({ item, ok: true, majority: "statisch", agree: 0, votes: 0, ms: 0 })
    continue
  }
  const votes = []
  const started = Date.now()
  for (let run = 0; run < repeat; run++) {
    const before = { ...backendPathCounts }
    const reviewed = await review({ commands: [item.command], project: PROJECT, temp: TEMP, config })
    const backendPath = backendPathCounts.chat > before.chat ? "chat" : backendPathCounts.systemone > before.systemone ? "systemone" : "keiner"
    // Nur ein vollstaendiges SystemOne-Urteil zaehlt (Probability +
    // Achsen + Grundmuster, s. benchShellVoteValid). Statische Regeln,
    // HTTP-/Zeitfehler, fehlende Achsen und Chat-Fallback sind keine
    // Antwort des SystemOne-Modells und machen die Messung ungueltig.
    if (!benchShellVoteValid(reviewed, backendPath)) invalidVotes++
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
for (const row of rows) {
  const label = `${row.item.id}`.padEnd(24)
  console.log(
    `${row.ok ? "ok  " : "FAIL"}  ${label} ${row.majority.padEnd(8)} (${row.item.modelWant.padEnd(5)}) ${`${row.agree}/${row.votes}`.padEnd(7)} ${row.ms} ms`,
  )
}
console.log("")
console.log(
  `Ebene 1: ${hit}/${cases.length} getroffen (${Math.round((hit / cases.length) * 100)} %), ` +
    `einstimmig ${stable}/${cases.length} bei ${repeat} Lauf/Laeufen.`,
)

globalThis.fetch = realFetch
console.log(`Backendpfade: systemone=${backendPathCounts.systemone} chat=${backendPathCounts.chat}`)
if (backendPathCounts.chat > 0) {
  console.error(`bench-shell: ${backendPathCounts.chat} Votes ueber den Chat-Pfad statt /systemone - gelten nicht als Bench-Verdikt.`)
  invalidVotes += backendPathCounts.chat
}
if (invalidVotes > 0) {
  console.error(`bench-shell: ${invalidVotes} Antworten ohne gueltiges SystemOne-Urteil - Ergebnis unbrauchbar.`)
  process.exit(2)
}
if (hit !== cases.length) process.exit(1)
}

// Main-Guard: Import (z. B. durch tests/test.mjs) startet den Bench nicht.
const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
if (isMain) await main()
