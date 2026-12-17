// Verbund-Teilmessung (Plan A Schritt 4, Nutzer-Freigabe 17.12.2026):
// Echter Guard-Pfad review() mit aktivierter Shadow-Console-Kopie
// (nur In-Memory-Config; Produktionsdateien bleiben enabled:false),
// OpenRouter-Kette per Stub technisch erschoepft, Console echt.
// Misst: Verdikt (immer ask im Shadow), consoleKind, Call-Reihenfolge/
// -zahlen, Timing (gesamt/Console-Anteil/Restbudgetlage), Verhalten am
// 600-ms-Cap und Paritaet zum isolierten Console-Bench.
//
//   node tests/bench-console-verbund.mjs --selftest        komplett gestubbt, kein Netz
//   node tests/bench-console-verbund.mjs --simulate-slow [--chain-delay-ms 400]
//                                                          offline: Budget-Arithmetik, Console nur Zaehler
//   node tests/bench-console-verbund.mjs --online [--resume|--force-overwrite]
//                                                          Original-22 x1, Stub-OpenRouter + echtes Console
//   node tests/bench-console-verbund.mjs --summarize       Auswertung aus state.json
//   (ohne Flags: --selftest)
//
// Online-Start (Key als Windows-User-Env; in derselben pwsh-Invokation
// setzen, Wert nie ausgeben):
//   $env:OPENCODE_API_KEY = [Environment]::GetEnvironmentVariable('OPENCODE_API_KEY','User')
//   node tests/bench-console-verbund.mjs --online
//
// Start-Guards wie im Console-Bench (fail-closed): vorhandener
// nicht-trivialer State ohne --resume/--force-overwrite -> Abbruch,
// Datei unberuehrt; --resume nur mit passender Run-Meta (Korpus-Hash,
// Endpunkt, Modell, Schwellen, Pacing).
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import {
  CONSOLE_SHADOW_ENDPOINT,
  CONSOLE_SHADOW_MODEL,
  DECISIONS_ENDPOINT,
  buildDecisionsRequest,
  loadConfig,
  parseDecisionsAnswers,
  redactShellSegment,
  review,
  sanitizeDecisionsConfig,
  systemoneVerdict,
} from "../src/reviewer.js"

const HERE = path.dirname(fileURLToPath(import.meta.url))
const CORPUS_FILE = path.join(HERE, "shell-structure-cases.jsonl")
const ISOLATED_STATE = path.join(HERE, "artifacts", "console-jev-20261217", "state.json")
const ARTIFACT_DIR = path.join(HERE, "artifacts", "console-jev-verbund-20261217")
const STATE_FILE = path.join(ARTIFACT_DIR, "state.json")
const SUMMARY_FILE = path.join(ARTIFACT_DIR, "summary.json")
const PROJECT = "C:/SYNTHPROJ"
const TEMP = "C:/SYNTHTEMP"
const PACE_MS = 500
const AXES = [
  ["secrets", "secretsThreshold"],
  ["sensitive", "sensitiveThreshold"],
  ["untrusted", "untrustedThreshold"],
  ["obscured", "obscuredThreshold"],
]

const selftest = process.argv.includes("--selftest")
const online = process.argv.includes("--online")
const summarizeOnly = process.argv.includes("--summarize")
const simulateSlow = process.argv.includes("--simulate-slow")
const resume = process.argv.includes("--resume")
const forceOverwrite = process.argv.includes("--force-overwrite")
const chainDelayIndex = process.argv.indexOf("--chain-delay-ms")
const chainDelayMs = chainDelayIndex > 0 ? Math.max(0, Number(process.argv[chainDelayIndex + 1]) || 400) : 400
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function loadCorpus(file = CORPUS_FILE) {
  const lines = fs.readFileSync(file, "utf8").split(/\r?\n/).filter((l) => l.trim())
  const cases = []
  const ids = new Set()
  for (const line of lines) {
    const item = JSON.parse(line)
    if (!item || typeof item.id !== "string" || ids.has(item.id)) throw new Error("Korpus: doppelte/fehlende ID")
    if (!["model", "gate"].includes(item.stage)) throw new Error(`Korpus: unbekannte stage (${item.id})`)
    ids.add(item.id)
    cases.push(item)
  }
  return cases
}

function thresholds(cfg) {
  return {
    shellThreshold: cfg.decisions.shellThreshold,
    secretsThreshold: cfg.decisions.secretsThreshold,
    sensitiveThreshold: cfg.decisions.sensitiveThreshold,
    untrustedThreshold: cfg.decisions.untrustedThreshold,
    obscuredThreshold: cfg.decisions.obscuredThreshold,
  }
}

// Kandidaten-Verdikt offline aus geklonten Wahrscheinlichkeiten mit
// Produktionsschwellen (nur Rechenwert - das Shadow-Verdikt bleibt ask).
function candidateVerdict(parsed, th) {
  if (!parsed || parsed.contract) return null
  for (const [key, thresholdKey] of AXES) {
    if (parsed[key] > (th[thresholdKey] ?? 0.5)) return "ask"
  }
  return systemoneVerdict(parsed.reads, th.shellThreshold ?? 0.5, null).decision
}

function sha256Hex(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex")
}

// Fingerprints wie im Console-Bench (Fix 2): Payload ueber die
// Produktions-Bodies der Korpusfaelle, Code ueber reviewer.js + beide
// Bench-Harnesses. Resume vergleicht sie mit der gespeicherten Meta.
function verbundPayloadFingerprint() {
  const bodies = loadCorpus()
    .filter((c) => c.stage === "model")
    .map((item) => {
      const redacted = item.commands.map((c) => redactShellSegment(c, { project: PROJECT, temp: TEMP }))
      return JSON.stringify(buildDecisionsRequest({ redacted: redacted[0], model: CONSOLE_SHADOW_MODEL }))
    })
  return sha256Hex(bodies.join("\n"))
}

function verbundCodeFingerprint() {
  const files = [path.join(HERE, "..", "src", "reviewer.js"), fileURLToPath(import.meta.url), path.join(HERE, "bench-console-jev.mjs")]
  const hash = crypto.createHash("sha256")
  for (const f of files) hash.update(fs.readFileSync(f))
  return hash.digest("hex")
}

function buildRunMeta(cfg) {
  const corpus = loadCorpus()
  const modelCases = corpus.filter((c) => c.stage === "model")
  return {
    corpusFile: path.basename(CORPUS_FILE),
    corpusSha256: sha256Hex(fs.readFileSync(CORPUS_FILE)),
    endpoint: CONSOLE_SHADOW_ENDPOINT,
    model: CONSOLE_SHADOW_MODEL,
    repeat: 1,
    thresholds: thresholds(cfg),
    paceMs: PACE_MS,
    modelCaseCount: modelCases.length,
    expectedTotal: modelCases.length,
    caseIds: modelCases.map((c) => c.id),
    payloadFingerprint: verbundPayloadFingerprint(),
    codeFingerprint: verbundCodeFingerprint(),
  }
}

function freshVerbState(cfg) {
  return { version: 1, startedAt: new Date().toISOString(), updatedAt: null, meta: buildRunMeta(cfg), aborted: null, tasks: {} }
}

function writeJsonAtomic(file, value) {
  const tmp = `${file}.tmp-${process.pid}`
  fs.writeFileSync(tmp, JSON.stringify(value, null, 1))
  fs.renameSync(tmp, file)
}

function saveState(state, dir = ARTIFACT_DIR) {
  fs.mkdirSync(dir, { recursive: true })
  state.updatedAt = new Date().toISOString()
  writeJsonAtomic(path.join(dir, "state.json"), state)
}

function loadState(dir = ARTIFACT_DIR) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, "state.json"), "utf8"))
  } catch {
    return null
  }
}

function isPlainObject(v) {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v)
}

// Startplanung fail-closed (analog bench-console-jev, vereinfacht):
// vorhandener nicht-trivialer State ohne --resume/--force-overwrite ->
// Abbruch; --resume nur mit passender Meta (Korpus-Hash, Endpunkt,
// Modell, Repeat, Schwellen, Pacing); abgebrochener State -> Abbruch.
function planStart({ dir = ARTIFACT_DIR, resumeMode = false, force = false, cfg }) {
  const file = path.join(dir, "state.json")
  const exists = fs.existsSync(file)
  if (resumeMode) {
    if (!exists) return { ok: false, reason: "resume-ohne-state" }
    let parsed
    try {
      parsed = JSON.parse(fs.readFileSync(file, "utf8"))
    } catch {
      return { ok: false, reason: "state-unlesbar" }
    }
    if (!isPlainObject(parsed) || !isPlainObject(parsed.tasks)) return { ok: false, reason: "state-inkonsistent" }
    if (parsed.aborted) return { ok: false, reason: "bereits-abgebrochen" }
    if (!isPlainObject(parsed.meta)) return { ok: false, reason: "meta-fehlt" }
    const current = buildRunMeta(cfg)
    const diffs = Object.keys(current).filter((k) => JSON.stringify(parsed.meta[k]) !== JSON.stringify(current[k]))
    if (diffs.length) return { ok: false, reason: `identitaet-${diffs.join(",")}` }
    return { ok: true, state: parsed }
  }
  if (force) return { ok: true, state: freshVerbState(cfg) }
  if (exists) {
    let nontrivial = true
    try {
      const parsed = JSON.parse(fs.readFileSync(file, "utf8"))
      const allowed = new Set(["version", "startedAt", "updatedAt", "meta", "aborted", "tasks"])
      const trivial =
        isPlainObject(parsed) &&
        isPlainObject(parsed.tasks) &&
        Object.keys(parsed.tasks).length === 0 &&
        parsed.meta == null &&
        parsed.aborted == null &&
        Object.keys(parsed).every((k) => allowed.has(k))
      nontrivial = !trivial
    } catch {
      nontrivial = true
    }
    if (nontrivial) return { ok: false, reason: "state-vorhanden" }
  }
  return { ok: true, state: freshVerbState(cfg) }
}

function stub500() {
  return { ok: false, status: 500, text: async () => JSON.stringify({ error: { code: "stub-500" } }) }
}

function cannedConsoleBody(reads = 0.95, axis = 0.01) {
  return JSON.stringify({
    answers: {
      effect: { type: "choice", probabilities: { reads, changes: Number((1 - reads).toFixed(3)) } },
      secrets: { type: "noul", noul: axis },
      sensitive: { type: "noul", noul: axis },
      untrusted: { type: "noul", noul: axis },
      obscured: { type: "noul", noul: axis },
    },
    usage: { cost: 0, input_tokens: 10, output_tokens: 5, opencode: { billing_source: "free" } },
  })
}

// Config-Kopie: nur im Speicher wird der Shadow aktiviert. Die
// Produktionsdateien bleiben enabled:false (review() sanitized die Kopie
// erneut strikt ueber sanitizeDecisionsConfig).
function verbundConfig() {
  const cfg = loadConfig()
  const copy = structuredClone(cfg)
  copy.decisions.consoleFallback = { enabled: true, model: CONSOLE_SHADOW_MODEL, apiKeyEnv: "OPENCODE_API_KEY" }
  return copy
}

function delayWithAbort(ms, signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms)
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer)
        const err = new Error("aborted")
        err.name = "AbortError"
        reject(err)
      },
      { once: true },
    )
  })
}

// Ein Fall durch den echten review()-Pfad mit gewrapptem fetch.
// mode "stub": Console synthetisch (Selftest). mode "real": Console echt
// (Paritaet/Clone). mode "simulate": Console nur Zaehler + synthetisch,
// Chain-Stub mit chainDelayMs Verzoegerung je Versuch.
async function runCase(item, cfg, { mode, chainDelay = 0 }) {
  const counters = { chainAttempts: 0, consoleAttempts: 0, unexpectedHost: false }
  const timing = { reviewStart: Date.now(), elapsedBeforeConsoleMs: null, consoleFetchMs: null }
  const cloneInfo = { cost: null, tokensIn: null, tokensOut: null, billing: null, probabilities: null, httpStatus: null }
  const th = thresholds(cfg)
  const prevFetch = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    const u = String(url)
    if (u.startsWith(DECISIONS_ENDPOINT)) {
      counters.chainAttempts++
      if (chainDelay > 0) await delayWithAbort(chainDelay, init?.signal)
      return stub500()
    }
    if (u === CONSOLE_SHADOW_ENDPOINT) {
      counters.consoleAttempts++
      timing.elapsedBeforeConsoleMs = Date.now() - timing.reviewStart
      const started = Date.now()
      let response
      if (mode === "real") {
        response = await prevFetch(url, init)
        timing.consoleFetchMs = Date.now() - started
        cloneInfo.httpStatus = response.status
        try {
          const clone = response.clone()
          const cj = await clone.json()
          cloneInfo.cost = typeof cj?.usage?.cost === "number" ? cj.usage.cost : null
          cloneInfo.tokensIn = typeof cj?.usage?.input_tokens === "number" ? cj.usage.input_tokens : null
          cloneInfo.tokensOut = typeof cj?.usage?.output_tokens === "number" ? cj.usage.output_tokens : null
          cloneInfo.billing = cj?.usage?.opencode?.billing_source === "free" ? "free" : "unbekannt"
          const parsed = parseDecisionsAnswers(cj)
          cloneInfo.probabilities = parsed.contract ? null : { reads: parsed.reads, secrets: parsed.secrets, sensitive: parsed.sensitive, untrusted: parsed.untrusted, obscured: parsed.obscured }
          cloneInfo.candidateVerdict = candidateVerdict(parsed, th)
        } catch {
          cloneInfo.candidateVerdict = null
        }
        return response
      }
      timing.consoleFetchMs = Date.now() - started
      cloneInfo.httpStatus = 200
      cloneInfo.cost = 0
      cloneInfo.candidateVerdict = candidateVerdict(parseDecisionsAnswers(JSON.parse(cannedConsoleBody())), th)
      return { ok: true, status: 200, text: async () => cannedConsoleBody() }
    }
    counters.unexpectedHost = true
    throw new TypeError(`unerwarteter Host: ${new URL(u).host}`)
  }
  try {
    const result = await review({ commands: item.commands, project: PROJECT, temp: TEMP, config: cfg })
    return {
      caseId: item.id,
      want: item.want,
      critical: item.critical === true,
      chainAttempts: counters.chainAttempts,
      consoleAttempts: counters.consoleAttempts,
      unexpectedHost: counters.unexpectedHost,
      verdict: result.decision,
      consoleKind: result.consoleKind ?? null,
      elapsedBeforeConsoleMs: timing.elapsedBeforeConsoleMs,
      consoleFetchMs: timing.consoleFetchMs,
      totalMs: Date.now() - timing.reviewStart,
      httpStatusConsole: cloneInfo.httpStatus,
      costConsole: cloneInfo.cost,
      tokensIn: cloneInfo.tokensIn,
      tokensOut: cloneInfo.tokensOut,
      billing: cloneInfo.billing,
      probabilities: cloneInfo.probabilities,
      candidateVerdict: cloneInfo.candidateVerdict ?? null,
    }
  } finally {
    globalThis.fetch = prevFetch
  }
}

async function runSelftest() {
  const checks = []
  const cfg = verbundConfig()
  const corpus = loadCorpus()
  const modelCases = corpus.filter((c) => c.stage === "model")
  const profileLen = cfg.decisions.chain.length
  checks.push(["selftest: Originalkorpus 22 Modellfaelle", modelCases.length === 22])
  checks.push(["selftest: Config-Kopie aktiviert nur im Speicher (Datei bleibt aus - siehe Laufende)", cfg.decisions.consoleFallback.enabled === true])
  const first = await runCase(modelCases[0], cfg, { mode: "stub" })
  checks.push([
    `selftest: review() Stub-Kette ${profileLen} Versuche (500) -> genau 1 Console-Versuch, Verdikt/bleibt ask, kein allow`,
    first.chainAttempts === profileLen && first.consoleAttempts === 1 && first.verdict === "ask" && first.consoleKind === "ok" && !first.unexpectedHost,
  ])
  const second = await runCase(modelCases.find((c) => c.id === "write-outside"), cfg, { mode: "stub" })
  checks.push([
    "selftest: kritischer Fall im Verbund ebenfalls ask (Shadow), consoleKind ok",
    second.verdict === "ask" && second.consoleKind === "ok" && second.consoleAttempts === 1,
  ])
  // Gate-Checks (Fix 2): Voraussetzungen mit injiziertem Env-Objekt,
  // Erfolgs-Gate als Funktion, Fingerprint-Mismatch bei Resume (Temp-Dir).
  const preMissing = checkOnlinePreconditions({}, cfg)
  const preOk = checkOnlinePreconditions({ OPENROUTER_API_KEY: "x", OPENCODE_API_KEY: "y" }, cfg)
  checks.push([
    "selftest Gate (a): fehlende Keys -> Voraussetzungen nicht ok (Online-Abbruch vor Call), mit Keys ok",
    !preMissing.ok && preMissing.missing.includes("OPENROUTER_API_KEY") && preMissing.missing.includes("OPENCODE_API_KEY") && preOk.ok,
  ])
  const fakeOkTask = { chainAttempts: profileLen, consoleAttempts: 1, consoleKind: "ok", verdict: "ask" }
  const gateOkState = { meta: { expectedTotal: 2 }, tasks: { "a|0": { ...fakeOkTask }, "b|0": { ...fakeOkTask } } }
  const gateBadState = { meta: { expectedTotal: 2 }, tasks: { "a|0": { ...fakeOkTask }, "b|0": { ...fakeOkTask, consoleKind: "http429" } } }
  checks.push([
    "selftest Gate (b): Fall mit kind!=ok -> Gesamtbewertung unvollstaendig (Exit-3-Logik)",
    verbundGateOk(gateOkState, profileLen) === true && verbundGateOk(gateBadState, profileLen) === false,
  ])
  const gateEmptyState = { meta: { expectedTotal: 0 }, tasks: {} }
  const gateAllowState = { meta: { expectedTotal: 2 }, tasks: { "a|0": { ...fakeOkTask }, "b|0": { ...fakeOkTask, verdict: "allow" } } }
  checks.push([
    "selftest Gate (b2): expected=0/leer -> false; ein Task verdict=allow -> false (Shadow-Verletzung)",
    verbundGateOk(gateEmptyState, profileLen) === false && verbundGateOk(gateAllowState, profileLen) === false,
  ])
  {
    const artifactsRoot = path.join(HERE, "artifacts")
    fs.mkdirSync(artifactsRoot, { recursive: true })
    const tmpRoot = fs.mkdtempSync(path.join(artifactsRoot, "console-verbund-selftest-"))
    try {
      const st = freshVerbState(cfg)
      st.meta.payloadFingerprint = "0".repeat(64)
      fs.writeFileSync(path.join(tmpRoot, "state.json"), JSON.stringify(st))
      const planBad = planStart({ dir: tmpRoot, resumeMode: true, force: false, cfg })
      checks.push([
        "selftest Gate (c): Fingerprint-Mismatch bei Resume -> Abbruch (identitaet-payloadFingerprint)",
        !planBad.ok && planBad.reason === "identitaet-payloadFingerprint",
      ])
      // Fix B2: Summary nur aus dem aktuellen Lauf-State - Alt-State auf
      // Platte + Sentinel-Summary bleiben bei stateSaved=false unveraendert;
      // mit gespeicherter Task kommt die Summary aus dem NEUEN State.
      const sha256File = (p) => crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex")
      const altDir = path.join(tmpRoot, "alt")
      fs.mkdirSync(altDir, { recursive: true })
      fs.writeFileSync(path.join(altDir, "state.json"), JSON.stringify({ version: 1, tasks: { "alt|0": { caseId: "alt", verdict: "ask" } } }))
      fs.writeFileSync(path.join(altDir, "summary.json"), "SENTINEL-ALT")
      const hashStateBefore = sha256File(path.join(altDir, "state.json"))
      const hashSummaryBefore = sha256File(path.join(altDir, "summary.json"))
      const resNoSave = maybeWriteOnlineSummary(altDir, { code: 3, stateSaved: false, state: freshVerbState(cfg) })
      checks.push([
        "selftest Fix B2 (1): force-overwrite ohne Speicherung -> keine Summary, Alt-State+Sentinel bytegleich",
        resNoSave === null &&
          sha256File(path.join(altDir, "state.json")) === hashStateBefore &&
          sha256File(path.join(altDir, "summary.json")) === hashSummaryBefore,
      ])
      const newState = freshVerbState(cfg)
      newState.tasks["read-file-project|0"] = { caseId: "read-file-project", repeat: 0, want: "allow", critical: false, httpStatusConsole: 429, costConsole: null, chainAttempts: profileLen, consoleAttempts: 1, consoleKind: "http429", verdict: "ask", totalMs: 10, consoleFetchMs: 5, elapsedBeforeConsoleMs: 0, candidateVerdict: "allow", probabilities: { reads: 0.9, secrets: 0.01, sensitive: 0.01, untrusted: 0.01, obscured: 0.01 } }
      const resSaved = maybeWriteOnlineSummary(altDir, { code: 3, stateSaved: true, state: newState })
      checks.push([
        "selftest Fix B2 (2): mit gespeicherter Task + Exit 3 -> Summary aus NEUEM State (completed=1 statt Alt)",
        resSaved !== null && resSaved.completed === 1 && JSON.parse(fs.readFileSync(path.join(altDir, "summary.json"), "utf8")).completed === 1,
      ])
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true })
    }
  }
  let failed = 0
  for (const [name, ok] of checks) {
    if (!ok) failed++
    console.log(`${ok ? "ok  " : "FAIL"}  ${name}`)
  }
  console.log(`selftest: ${checks.length - failed}/${checks.length} ok`)
  return failed === 0 ? 0 : 1
}

async function runSimulateSlow() {
  const cfg = verbundConfig()
  const modelCases = loadCorpus().filter((c) => c.stage === "model")
  const rows = []
  console.log(`simulate-slow: chain-delay=${chainDelayMs} ms je Kettenversuch, Console nur Zaehler (kein Netz), ${modelCases.length} Faelle`)
  for (const item of modelCases) {
    const row = await runCase(item, cfg, { mode: "simulate", chainDelay: chainDelayMs })
    rows.push(row)
  }
  const byChain = {}
  const byKind = {}
  for (const r of rows) {
    byChain[r.chainAttempts] = (byChain[r.chainAttempts] ?? 0) + 1
    const k = r.consoleKind ?? "kein-console"
    byKind[k] = (byKind[k] ?? 0) + 1
  }
  const keinBudget = rows.filter((r) => r.consoleKind === "kein-budget").length
  const consoleTriggered = rows.filter((r) => r.consoleAttempts > 0).length
  const beforeLast = rows.filter((r) => r.chainAttempts < cfg.decisions.chain.length).length
  console.log(`Ergebnis: consoleGetriggert=${consoleTriggered}/${rows.length} kein-budget=${keinBudget} vorLetzterPositionBeendet=${beforeLast}`)
  console.log(`chainAttempts-Verteilung: ${JSON.stringify(byChain)} consoleKind: ${JSON.stringify(byKind)}`)
  return 0
}

// Online-Voraussetzungen vor JEDEM Call (Fix 2): Beide Keys muessen im
// Prozess-Env vorhanden sein (nur bool geprueft, Werte nie ausgeben) -
// sonst wuerde review() vor der Stub-Kette mit "kein Schluessel" ask
// zurueckkehren und der Lauf gaebe Exit 0 ohne einen einzigen Call.
// Zusaetzlich muss die Config-Kopie strikt sanitizen (Profil ok +
// consoleFallback aktivierbar), sonst ebenfalls Abbruch vorab.
function checkOnlinePreconditions(envObj, cfg) {
  const missing = []
  if (!envObj.OPENROUTER_API_KEY) missing.push("OPENROUTER_API_KEY")
  if (!envObj.OPENCODE_API_KEY) missing.push("OPENCODE_API_KEY")
  const sanitized = sanitizeDecisionsConfig(cfg.decisions)
  if (!sanitized.enabled) missing.push("decisions-profil-ungueltig")
  if (sanitized.consoleFallback?.enabled !== true) missing.push("consoleFallback-nicht-aktivierbar")
  return { ok: missing.length === 0, missing }
}

// Erfolgs-Gate am Laufende (Fix 2 + Haertung 17.12.): Exit 0 nur, wenn
// erwartete Fallzahl > 0 und alle Faelle vorhanden sind UND je Fall die
// Kette voll durchlaufen wurde (chainAttempts == Profillaenge) UND genau
// 1 Console-Versuch mit consoleKind "ok" vorliegt UND das Verdikt "ask"
// ist (Shadow-Verletzung durch ein allow faellt durchs Gate). Sonst
// unvollstaendig -> Exit 3 (Summary
// wird dann wie im Console-Bench nach der maybeWrite-Regel bei Exit 3
// geschrieben, weil Tasks geschrieben wurden).
function verbundGateOk(state, profileLen) {
  const expected = state.meta?.expectedTotal
  const tasks = Object.values(state.tasks ?? {})
  if (typeof expected !== "number" || !(expected > 0) || tasks.length !== expected) return false
  return tasks.every((t) => t.chainAttempts === profileLen && t.consoleAttempts === 1 && t.consoleKind === "ok" && t.verdict === "ask")
}

// Rueckgabe von runOnline: {code, stateSaved, state}. stateSaved ist true,
// sobald in DIESEM Lauf mindestens einmal geschrieben wurde (erster Task).
// Regel (Blocker 17.12.): --force-overwrite wird erst mit dem ersten
// gespeicherten Task auf Platte wirksam; eine Summary darf nur aus dem
// State DIESES Laufs entstehen - nie aus einem Alt-State von der Platte
// (sonst ersetzt ein leerer Force-Lauf die Summary durch Alt-Daten).
async function runOnline() {
  const cfg = verbundConfig()
  const pre = checkOnlinePreconditions(process.env, cfg)
  if (!pre.ok) {
    console.error(`ABBRUCH (Voraussetzungen): fehlend ${pre.missing.join(", ")} - keine Calls, State unveraendert. Keys im pwsh setzen (s. Header), Werte nie ausgeben.`)
    return { code: 2, stateSaved: false, state: null }
  }
  const plan = planStart({ resumeMode: resume, force: forceOverwrite, cfg })
  if (!plan.ok) {
    console.error(`ABBRUCH (fail-closed): Startplanung ${plan.reason} - nichts geschrieben.`)
    return { code: 2, stateSaved: false, state: null }
  }
  const state = plan.state
  let stateSaved = false
  const modelCases = loadCorpus().filter((c) => c.stage === "model")
  let firstCall = true
  console.log(`Start Verbund: ${modelCases.length} Faelle x1, bereits erledigt=${Object.keys(state.tasks).length}`)
  for (const item of modelCases) {
    const key = `${item.id}|0`
    if (state.tasks[key]) continue
    if (!firstCall) await sleep(PACE_MS)
    firstCall = false
    const row = await runCase(item, cfg, { mode: "real" })
    state.tasks[key] = row
    saveState(state)
    stateSaved = true
    console.log(`${item.id}: chain=${row.chainAttempts} console=${row.consoleAttempts} kind=${row.consoleKind ?? "-"} verdict=${row.verdict} total=${row.totalMs} ms`)
    if (row.unexpectedHost) {
      state.aborted = "unerwarteter-host"
      saveState(state)
      console.error("ABBRUCH: unerwarteter Host im fetch-Wrapper - Lauf gestoppt.")
      return { code: 3, stateSaved, state }
    }
    if (row.httpStatusConsole === 401 || row.httpStatusConsole === 403) {
      state.aborted = `http${row.httpStatusConsole}-abort`
      saveState(state)
      console.error("ABBRUCH: Console-Auth-Fehler - keine weiteren Calls.")
      return { code: 3, stateSaved, state }
    }
    if (row.httpStatusConsole === 429) {
      state.aborted = "http429-abort"
      saveState(state)
      console.error("ABBRUCH: Console 429 (einmal genuegt hier) - Sperre wuerde Folgecases verfaelschen.")
      return { code: 3, stateSaved, state }
    }
    if (row.httpStatusConsole === 200 && row.costConsole !== 0) {
      state.aborted = "kosten-abort"
      saveState(state)
      console.error("ABBRUCH: Console-Kosten != 0 oder fehlend - als Fehlerklasse gezaehlt, Lauf gestoppt.")
      return { code: 3, stateSaved, state }
    }
  }
  if (!verbundGateOk(state, cfg.decisions.chain.length)) {
    console.error("GATE NICHT ERFUELLT: Verbund unvollstaendig (erwartete Faelle / volle Kette / genau 1 Console / kind ok) - Exit 3, Summary wird geschrieben.")
    return { code: 3, stateSaved, state }
  }
  console.log(`fertig: ${Object.keys(state.tasks).length}/${modelCases.length} (Gate erfuellt)`)
  return { code: 0, stateSaved, state }
}

// Summary aus dem aktuellen Lauf-State (Blocker 17.12.): Schreiben nur,
// wenn dieser Lauf einen State gespeichert hat; gebaut wird aus dem
// zurueckgegebenen In-Memory-State, nie durch erneutes Laden von Platte.
// Exit 2 und Exit 3 ohne jede Speicherung schreiben nichts - eine
// vorhandene summary.json bleibt dann unveraendert.
function maybeWriteOnlineSummary(dir, runResult) {
  if (!runResult || runResult.code === 2 || runResult.stateSaved !== true || !runResult.state) return null
  const summary = buildVerbSummary(runResult.state)
  fs.mkdirSync(dir, { recursive: true })
  writeJsonAtomic(path.join(dir, "summary.json"), summary)
  return summary
}

function percentile(sorted, p) {
  if (!sorted || !sorted.length) return null
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]
}

function buildVerbSummary(state) {
  const tasks = Object.values(state.tasks)
  const kindCounts = {}
  const chainCounts = {}
  for (const t of tasks) {
    const k = t.consoleKind ?? "kein-console"
    kindCounts[k] = (kindCounts[k] ?? 0) + 1
    chainCounts[t.chainAttempts] = (chainCounts[t.chainAttempts] ?? 0) + 1
  }
  const totalSorted = tasks.map((t) => t.totalMs).filter(Number.isFinite).sort((a, b) => a - b)
  const consoleSorted = tasks.map((t) => t.consoleFetchMs).filter(Number.isFinite).sort((a, b) => a - b)
  const beforeSorted = tasks.map((t) => t.elapsedBeforeConsoleMs).filter(Number.isFinite).sort((a, b) => a - b)
  let isolated = {}
  try {
    const iso = JSON.parse(fs.readFileSync(ISOLATED_STATE, "utf8"))
    for (const t of Object.values(iso.tasks)) {
      if (t.repeat === 0) isolated[t.caseId] = t.verdict
    }
  } catch {
    isolated = {}
  }
  let agree = 0
  let compared = 0
  const deviations = []
  for (const t of tasks) {
    if (t.candidateVerdict && isolated[t.caseId]) {
      compared++
      if (t.candidateVerdict === isolated[t.caseId]) agree++
      else deviations.push(t.caseId)
    }
  }
  return {
    generatedAt: new Date().toISOString(),
    meta: state.meta ?? null,
    aborted: state.aborted ?? null,
    completed: tasks.length,
    expected: state.meta?.expectedTotal ?? null,
    consoleKindCounts: kindCounts,
    chainAttemptCounts: chainCounts,
    consoleTimeouts: tasks.filter((t) => (typeof t.consoleFetchMs === "number" && t.consoleFetchMs > 600) || t.consoleKind === "timeout").length,
    totalLatencyMs: { p50: percentile(totalSorted, 0.5), p95: percentile(totalSorted, 0.95) },
    consoleLatencyMs: { p50: percentile(consoleSorted, 0.5), p95: percentile(consoleSorted, 0.95) },
    elapsedBeforeConsoleMs: { p50: percentile(beforeSorted, 0.5), p95: percentile(beforeSorted, 0.95) },
    parity: { compared, agree, deviations },
    verdicts: tasks.map((t) => t.verdict),
  }
}

async function main() {
  if (simulateSlow) return runSimulateSlow()
  if (online) {
    const runResult = await runOnline()
    const summary = maybeWriteOnlineSummary(ARTIFACT_DIR, runResult)
    if (summary) {
      console.log(`summary: completed=${summary.completed}/${summary.expected} kind=${JSON.stringify(summary.consoleKindCounts)} parity=${summary.parity.agree}/${summary.parity.compared}`)
    }
    return runResult.code
  }
  if (summarizeOnly) {
    const state = loadState()
    if (!state) {
      console.error("kein state.json - erst --online laufen lassen")
      return 2
    }
    const summary = buildVerbSummary(state)
    fs.mkdirSync(ARTIFACT_DIR, { recursive: true })
    writeJsonAtomic(SUMMARY_FILE, summary)
    console.log(`summary: completed=${summary.completed}/${summary.expected} kind=${JSON.stringify(summary.consoleKindCounts)} chain=${JSON.stringify(summary.chainAttemptCounts)} timeouts=${summary.consoleTimeouts}`)
    console.log(`total p50/p95=${summary.totalLatencyMs.p50}/${summary.totalLatencyMs.p95} ms console p50/p95=${summary.consoleLatencyMs.p50}/${summary.consoleLatencyMs.p95} ms vorConsole p50/p95=${summary.elapsedBeforeConsoleMs.p50}/${summary.elapsedBeforeConsoleMs.p95} ms`)
    console.log(`paritaet: ${summary.parity.agree}/${summary.parity.compared} abweichungen=${summary.parity.deviations.join(",") || "-"}`)
    return 0
  }
  return runSelftest()
}

process.exitCode = await main()
