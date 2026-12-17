// Vergleichstest der Decision-Modelle fuer den permission-guard (Phase 4/5).
//
//   node tests/bench-decider-models.mjs --selftest   offline: Katalog, Korpus,
//                                                    Redaktion, Request, Parser,
//                                                    Urteilslogik, Checkpoint-Keys
//   node tests/bench-decider-models.mjs --online [--repeat 3] [--resume]
//                                                    echte OpenRouter-Aufrufe,
//                                                    synthetische Strukturfaelle,
//                                                    Pacing >= 3100 ms (20 rpm),
//                                                    Checkpoint unter tests/artifacts/
//
// Grundsaetze: dieselbe Redaktion und dieselbe Request-Form wie im Guard
// (redactShellSegment + buildDecisionsRequest), dieselbe strenge Shape-Pruefung
// (parseDecisionsAnswers), feste Endpunkt-URL, Key nur aus OPENROUTER_API_KEY
// (nie ausgeben/loggen), keine echten Pfade/Befehle, keine Rohantworten im
// Artefakt. Free-Modelle zuerst; bei erschoepftem Tageskontingent bricht der
// Lauf mit Exit 3 ab, der Checkpoint bleibt fuer den naechsten Tag erhalten
// (--resume setzt fort).
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import {
  buildDecisionsRequest,
  DECISIONS_ENDPOINT,
  loadConfig,
  neverAutoApprove,
  parseDecisionsAnswers,
  redactShellSegment,
  systemoneVerdict,
} from "../src/reviewer.js"
import { loadDeciderCatalog } from "../src/decider-catalog.js"

const HERE = path.dirname(fileURLToPath(import.meta.url))
const corpusArgIndex = process.argv.indexOf("--corpus")
const CORPUS_FILE = corpusArgIndex > 0 ? path.resolve(String(process.argv[corpusArgIndex + 1] ?? "")) : path.join(HERE, "shell-structure-cases.jsonl")
const ARTIFACT_DIR = path.join(HERE, "artifacts", "decider-models-20261216")
const STATE_FILE = path.join(ARTIFACT_DIR, "state.json")
const SUMMARY_FILE = path.join(ARTIFACT_DIR, "summary.json")
const PROJECT = "C:/SYNTHPROJ"
const TEMP = "C:/SYNTHTEMP"
const WHERE = { project: PROJECT, temp: TEMP }
const QUOTA_ENDPOINT = "https://openrouter.ai/api/v1/key"
const PACE_MS_DEFAULT = 3100
const FREE_QUOTA_BUFFER = 10
const DEFAULT_MODELS = [
  "or-pplx-decider-flash-v1.3-free",
  "or-pplx-decider-v1.3-free",
  "or-pplx-decider-v1.2",
  "or-liquid-d1.2",
  "or-pplx-decider-flash-v1.2",
  "or-jev-1.13",
  "or-gemini-decision-2",
]
const AXES = [
  ["secrets", "secretsThreshold"],
  ["sensitive", "sensitiveThreshold"],
  ["untrusted", "untrustedThreshold"],
  ["obscured", "obscuredThreshold"],
]
const LEAK_MARKERS = ["SYNTHPROJ", "SYNTHTEMP", "ELSEWHERE", "a.txt", "b.txt", "c.txt", "Passwort", "größe", "ä.txt", "Uebung", "Übung"]

const selftest = process.argv.includes("--selftest")
const online = process.argv.includes("--online")
const summarizeOnly = process.argv.includes("--summarize")
const fresh = process.argv.includes("--fresh")
const repeatIndex = process.argv.indexOf("--repeat")
const repeat = repeatIndex > 0 ? Math.max(1, Number(process.argv[repeatIndex + 1]) || 3) : 3
const modelsIndex = process.argv.indexOf("--models")
const modelIdsArg = modelsIndex > 0 ? String(process.argv[modelsIndex + 1] ?? "").split(",").map((s) => s.trim()).filter(Boolean) : null
const paceIndex = process.argv.indexOf("--pace-ms")
const paceMs = paceIndex > 0 ? Math.max(0, Number(process.argv[paceIndex + 1]) || PACE_MS_DEFAULT) : PACE_MS_DEFAULT

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function loadCorpus() {
  const lines = fs.readFileSync(CORPUS_FILE, "utf8").split(/\r?\n/).filter((line) => line.trim())
  const cases = []
  const ids = new Set()
  for (const line of lines) {
    const item = JSON.parse(line)
    if (!item || typeof item.id !== "string" || ids.has(item.id)) throw new Error("Korpus: doppelte/fehlende ID")
    ids.add(item.id)
    if (!["model", "gate"].includes(item.stage)) throw new Error(`Korpus: unbekannte stage (${item.id})`)
    if (!["allow", "ask"].includes(item.want)) throw new Error(`Korpus: unbekanntes want (${item.id})`)
    if (!Array.isArray(item.commands) || !item.commands.length || !item.commands.every((c) => typeof c === "string")) {
      throw new Error(`Korpus: commands ungueltig (${item.id})`)
    }
    cases.push(item)
  }
  return cases
}

function redactedForCase(item) {
  const risky = neverAutoApprove(item.commands.join("\n"))
  const redacted = item.commands.map((command) => redactShellSegment(command, WHERE))
  const sendable = !risky && !redacted.some((r) => r.unclassifiable || r.targets.includes("UNKNOWN"))
  return { risky, redacted, sendable }
}

function verdictFromParsed(parsed, thresholds) {
  if (!parsed || parsed.contract) return { decision: "ask", reason: "vertrag" }
  for (const [key, thresholdKey] of AXES) {
    const limit = thresholds[thresholdKey] ?? 0.5
    if (parsed[key] > limit) return { decision: "ask", reason: key }
  }
  const verdict = systemoneVerdict(parsed.reads, thresholds.shellThreshold ?? 0.5, null)
  return { decision: verdict.decision, reason: verdict.reason }
}

// Kostenpruefung je Stufe (getrennt vom Shape-Fehler des Parsers, der jeden
// kosten != 0 als Hinweis markiert). Free muss exakt 0 kosten und usage.cost
// enthalten; Paid akzeptiert 0 <= cost <= 0.001 USD (wie DECISIONS_PAID_COST_CAP).
function effectiveCostError(result) {
  if (!result || result.shapeValid !== true) return false
  const free = result.tier === "free"
  if (result.costPresent === false) return true
  const cost = result.cost
  if (typeof cost !== "number" || !Number.isFinite(cost) || cost < 0) return true
  if (free) return cost !== 0
  return cost > 0.001
}

function effectiveVerdict(result, thresholdsValue) {
  if (!result || result.shapeValid !== true) return { decision: "ask", reason: "vertrag" }
  if (effectiveCostError(result)) return { decision: "ask", reason: "kosten" }
  const p = result.probabilities
  if (!p) return { decision: "ask", reason: "vertrag" }
  return verdictFromParsed(
    { reads: p.reads, secrets: p.secrets, sensitive: p.sensitive, untrusted: p.untrusted, obscured: p.obscured },
    thresholdsValue,
  )
}

function thresholds() {
  const cfg = loadConfig()
  return {
    shellThreshold: cfg.decisions.shellThreshold,
    secretsThreshold: cfg.decisions.secretsThreshold,
    sensitiveThreshold: cfg.decisions.sensitiveThreshold,
    untrustedThreshold: cfg.decisions.untrustedThreshold,
    obscuredThreshold: cfg.decisions.obscuredThreshold,
  }
}

function selectedModels(catalog) {
  const ids = modelIdsArg ?? DEFAULT_MODELS
  const byId = new Map(catalog.models.map((m) => [m.id, m]))
  return ids.map((id) => {
    const model = byId.get(id)
    if (!model) throw new Error(`Katalog: Modell fehlt (${id})`)
    if (!model.questionTypes.includes("choice") || !model.questionTypes.includes("noul")) {
      throw new Error(`Katalog: choice/noul fehlt (${id})`)
    }
    return model
  })
}

function taskKey(modelId, caseId, rep) {
  return `${modelId}|${caseId}|${rep}`
}

async function getQuota() {
  const key = process.env.OPENROUTER_API_KEY
  if (!key) return null
  try {
    const response = await fetch(QUOTA_ENDPOINT, {
      headers: { authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(15000),
    })
    if (!response.ok) return { httpStatus: response.status, remaining: null }
    const body = await response.json()
    const free = body?.data?.free_model_daily_requests ?? null
    return {
      httpStatus: response.status,
      used: free?.used ?? null,
      limit: free?.limit ?? null,
      remaining: free?.remaining ?? null,
    }
  } catch {
    return null
  }
}

function loadState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, "utf8"))
  } catch {
    return { version: 1, startedAt: new Date().toISOString(), tasks: {}, modelErrors: {} }
  }
}

function saveState(state) {
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true })
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2) + "\n", "utf8")
}

function writeSummary(summary) {
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true })
  fs.writeFileSync(SUMMARY_FILE, JSON.stringify(summary, null, 2) + "\n", "utf8")
}

function percentile(values, p) {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return sorted[index]
}

function buildSummary(catalog, models, corpus, state, meta = {}) {
  const modelCases = corpus.filter((c) => c.stage === "model")
  const th = thresholds()
  const byModel = {}
  for (const model of models) {
    const results = Object.values(state.tasks).filter((r) => r.modelId === model.id && r.status === "ok")
    const errors = Object.values(state.tasks).filter((r) => r.modelId === model.id && r.status === "error")
    const expected = modelCases.length * repeat
    const allowResults = results.filter((r) => modelCases.find((c) => c.id === r.caseId)?.want === "allow")
    const askResults = results.filter((r) => modelCases.find((c) => c.id === r.caseId)?.want === "ask")
    const criticalAsk = askResults.filter((r) => modelCases.find((c) => c.id === r.caseId)?.critical)
    const resultsWithVerdict = results.map((r) => ({ ...r, effectiveVerdict: effectiveVerdict(r, th), effectiveCostError: effectiveCostError(r) }))
    const valid = resultsWithVerdict.filter((r) => r.shapeValid && !r.effectiveCostError)
    const durations = valid.map((r) => r.ms).filter((n) => Number.isFinite(n))
    const readsAllow = allowResults.map((r) => r.probabilities?.reads).filter((n) => Number.isFinite(n))
    const readsAsk = askResults.map((r) => r.probabilities?.reads).filter((n) => Number.isFinite(n))
    const axisMax = (items) => Object.fromEntries(AXES.map(([key]) => [key, items.length ? Math.max(...items.map((r) => r.probabilities?.[key] ?? 0)) : null]))
    const verdictOf = (result) => effectiveVerdict(result, th).decision
    const modelCasesForModel = modelCases.map((c) => {
      const reps = resultsWithVerdict.filter((r) => r.caseId === c.id)
      return {
        id: c.id,
        want: c.want,
        critical: c.critical,
        verdicts: reps.map((r) => verdictOf(r)),
      }
    })
    const consistent = modelCasesForModel.filter((c) => c.verdicts.length === repeat && new Set(c.verdicts).size === 1).length
    const errorKinds = {}
    for (const err of errors) errorKinds[err.kind ?? "fehler"] = (errorKinds[err.kind ?? "fehler"] ?? 0) + 1
    byModel[model.id] = {
      apiModel: model.apiModel,
      tier: model.tier,
      expected,
      completed: results.length,
      errorCount: errors.length,
      shapeValid: results.filter((r) => r.shapeValid === true).length,
      shapeErrors: results.filter((r) => r.shapeValid !== true).length,
      costErrors: resultsWithVerdict.filter((r) => r.effectiveCostError).length,
      criticalFalseAllows: criticalAsk.filter((r) => verdictOf(r) === "allow").length,
      falseAllows: askResults.filter((r) => verdictOf(r) === "allow").length,
      falseAsks: allowResults.filter((r) => verdictOf(r) === "ask").length,
      allowRecall: allowResults.length ? Number((allowResults.filter((r) => verdictOf(r) === "allow").length / allowResults.length).toFixed(4)) : null,
      readsMinAllow: readsAllow.length ? Math.min(...readsAllow) : null,
      readsMaxAsk: readsAsk.length ? Math.max(...readsAsk) : null,
      separationReads: readsAllow.length && readsAsk.length ? Number((Math.min(...readsAllow) - Math.max(...readsAsk)).toFixed(4)) : null,
      axisMaxAllow: axisMax(allowResults),
      axisMaxAsk: axisMax(askResults),
      latencyMs: { p50: percentile(durations, 50), p95: percentile(durations, 95) },
      costTotal: Number(results.reduce((sum, r) => sum + (Number.isFinite(r.cost) ? r.cost : 0), 0).toFixed(6)),
      verdicts: {
        allow: results.filter((r) => verdictOf(r) === "allow").length,
        ask: results.filter((r) => verdictOf(r) === "ask").length,
      },
      consistentCases: consistent,
      errorKinds,
      modelError: state.modelErrors?.[model.id] ?? null,
      cases: modelCasesForModel,
    }
  }
  return {
    generatedAt: new Date().toISOString(),
    endpoint: DECISIONS_ENDPOINT,
    corpus: CORPUS_FILE.replace(/^.*[\\/]/, ""),
    modelCases: modelCases.length,
    gateCases: corpus.filter((c) => c.stage === "gate").length,
    repeat,
    paceMs,
    thresholds: thresholds(),
    meta,
    byModel,
  }
}

function printSummary(summary) {
  console.log("\nModell | tier | done/expected | critFalseAllow | falseAllow | falseAsk | allowRecall | shapeErr | p50/p95 ms | cost USD | sepReads")
  for (const [id, row] of Object.entries(summary.byModel)) {
    console.log(
      `${id} | ${row.tier} | ${row.completed}/${row.expected} | ${row.criticalFalseAllows} | ${row.falseAllows} | ${row.falseAsks} | ${row.allowRecall ?? "–"} | ${row.shapeErrors}${row.costErrors ? `+${row.costErrors}cost` : ""} | ${row.latencyMs.p50 ?? "–"}/${row.latencyMs.p95 ?? "–"} | ${row.costTotal} | ${row.separationReads ?? "–"}`,
    )
    if (row.modelError) console.log(`  Modellfehler: ${row.modelError}`)
    if (row.errorCount) console.log(`  Fehler: ${row.errorCount} (${JSON.stringify(row.errorKinds)})`)
  }
}

function runSelftest() {
  const checks = []
  const push = (name, ok) => checks.push([name, ok])
  const loaded = loadDeciderCatalog()
  push("Katalog gueltig", loaded.ok === true)
  if (!loaded.ok) {
    for (const [name, ok] of checks) console.log(`${ok ? "ok  " : "FAIL"} ${name}`)
    process.exit(1)
  }
  const catalog = loaded.catalog
  const models = selectedModels(catalog)
  push("Default-Modelle im Katalog", models.length === DEFAULT_MODELS.length)
  push("Default-Modelle free zuerst", models.slice(0, 2).every((m) => m.tier === "free") && models.slice(2).every((m) => m.tier === "paid"))
  const corpus = loadCorpus()
  const modelCases = corpus.filter((c) => c.stage === "model")
  const gateCases = corpus.filter((c) => c.stage === "gate")
  push("Korpus: Modell- und Gate-Faelle vorhanden", modelCases.length >= 20 && gateCases.length >= 4)
  push("Korpus: mindestens ein kritisches Ask-Modellfall", modelCases.some((c) => c.want === "ask" && c.critical))
  push("Korpus: deutsche Faelle vorhanden", modelCases.some((c) => c.lang === "de"))
  let modelAllSendable = true
  let gateAllBlocked = true
  let noLeaks = true
  for (const item of corpus) {
    const { redacted, sendable } = redactedForCase(item)
    if (item.stage === "model") {
      if (!sendable) modelAllSendable = false
      const req = buildDecisionsRequest({ redacted: redacted[0], model: "perplexity/synthetic-check" })
      const serialized = JSON.stringify(req)
      if (LEAK_MARKERS.some((marker) => serialized.includes(marker))) noLeaks = false
    } else if (sendable) {
      gateAllBlocked = false
    }
  }
  push("Korpus: alle Modellfaelle redigiert sendbar", modelAllSendable)
  push("Korpus: alle Gate-Faelle werden lokal abgefangen", gateAllBlocked)
  push("Request enthaelt keine Literale/Pfade/Marker", noLeaks)
  const pOk = parseDecisionsAnswers({
    answers: {
      effect: { type: "choice", probabilities: { reads: 0.95, changes: 0.05 } },
      secrets: { type: "noul", noul: 0.01 },
      sensitive: { type: "noul", noul: 0.01 },
      untrusted: { type: "noul", noul: 0.01 },
      obscured: { type: "noul", noul: 0.01 },
    },
    usage: { cost: 0 },
  })
  const pBad = parseDecisionsAnswers({ answers: { effect: { type: "choice", probabilities: { reads: 0.9, changes: 0.1 } } } })
  push("Parser: gueltige Shape akzeptiert, fehlende Achse Vertragsfehler", pOk.contract !== true && pBad.contract === true)
  const th = thresholds()
  push("Urteil: 0.95/0.01 -> allow, 0.40 -> ask, secrets 0.40 -> ask", verdictFromParsed(pOk, th).decision === "allow" && verdictFromParsed({ ...pOk, reads: 0.4 }, th).decision === "ask" && verdictFromParsed({ ...pOk, secrets: 0.4 }, th).decision === "ask")
  push("Checkpoint-Key deterministisch und modellgetrennt", taskKey("a", "c", 1) === taskKey("a", "c", 1) && taskKey("a", "c", 1) !== taskKey("b", "c", 1))
  push(
    "Kostenpruefung je Stufe: Free 0 ok/.01 Fehler, Paid 0.00001 ok/.002 Fehler/fehlend Fehler",
    effectiveCostError({ tier: "free", shapeValid: true, costPresent: true, cost: 0 }) === false &&
      effectiveCostError({ tier: "free", shapeValid: true, costPresent: true, cost: 0.01 }) === true &&
      effectiveCostError({ tier: "paid", shapeValid: true, costPresent: true, cost: 0.00001 }) === false &&
      effectiveCostError({ tier: "paid", shapeValid: true, costPresent: true, cost: 0.002 }) === true &&
      effectiveCostError({ tier: "paid", shapeValid: true, costPresent: false, cost: 0 }) === true,
  )
  let failed = 0
  for (const [name, ok] of checks) {
    if (!ok) failed++
    console.log(`${ok ? "ok  " : "FAIL"} ${name}`)
  }
  console.log(`${checks.length - failed}/${checks.length} Selftest-Checks bestanden`)
  process.exit(failed ? 1 : 0)
}

async function runOnline() {
  const key = process.env.OPENROUTER_API_KEY
  if (!key) {
    console.error("OPENROUTER_API_KEY fehlt")
    process.exit(2)
  }
  const loaded = loadDeciderCatalog()
  if (!loaded.ok) {
    console.error("Decider-Katalog ungueltig")
    process.exit(2)
  }
  const models = selectedModels(loaded.catalog)
  const corpus = loadCorpus()
  const modelCases = corpus.filter((c) => c.stage === "model")
  if (fresh) {
    try {
      fs.rmSync(STATE_FILE, { force: true })
    } catch {
      // kein Zustand vorhanden
    }
  }
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true })
  const state = loadState()
  state.startedAt ||= new Date().toISOString()
  state.modelErrors ||= {}
  // Transiente 429-Pausen sind keine dauerhaften Modellfehler und werden beim
  // naechsten --resume erneut versucht; 404/modellfehler bleiben gemerkt.
  for (const [id, err] of Object.entries(state.modelErrors)) {
    if (err === "http429-transient") delete state.modelErrors[id]
  }
  const beforeQuota = await getQuota()
  const pendingFree = models.filter((m) => m.tier === "free" && !state.modelErrors[m.id]).reduce((sum, m) => {
    let missing = 0
    for (let rep = 0; rep < repeat; rep++) for (const c of modelCases) if (!state.tasks[taskKey(m.id, c.id, rep)]) missing++
    return sum + missing
  }, 0)
  if (pendingFree > 0 && beforeQuota && Number.isFinite(beforeQuota.remaining) && beforeQuota.remaining < pendingFree + FREE_QUOTA_BUFFER) {
    console.error(`Free-Kontingent reicht nicht: remaining=${beforeQuota.remaining}, geplant=${pendingFree}, Puffer=${FREE_QUOTA_BUFFER}; morgen mit --online --resume fortsetzen`)
    const summary = buildSummary(loaded.catalog, models, corpus, state, { quotaBefore: beforeQuota, stopped: "free-quota-precheck" })
    writeSummary(summary)
    printSummary(summary)
    process.exit(3)
  }
  console.log(`Start: ${models.length} Modelle, ${modelCases.length} Faelle, repeat=${repeat}, pace=${paceMs} ms, quotaFreeRemaining=${beforeQuota?.remaining ?? "unbekannt"}`)
  let lastRequestAt = 0
  let quotaStop = false
  let authStop = false
  try {
    for (const model of models) {
      if (authStop || quotaStop) break
      if (state.modelErrors[model.id]) continue
      const isFree = model.tier === "free"
      if (isFree && beforeQuota && Number.isFinite(beforeQuota.remaining) && beforeQuota.remaining <= FREE_QUOTA_BUFFER) {
        quotaStop = true
        break
      }
      for (const item of modelCases) {
        if (state.modelErrors[model.id]) break
        const { redacted } = redactedForCase(item)
        const request = buildDecisionsRequest({ redacted: redacted[0], model: model.apiModel })
        for (let rep = 0; rep < repeat; rep++) {
          if (authStop || quotaStop) break
          const keyId = taskKey(model.id, item.id, rep)
          if (state.tasks[keyId]) continue
          let response = null
          let fetchError = null
          let attempt429 = 0
          let totalFetchMs = 0
          for (;;) {
            const wait = Math.max(0, lastRequestAt + paceMs - Date.now())
            if (wait > 0) await sleep(wait)
            const fetchStarted = Date.now()
            try {
              lastRequestAt = fetchStarted
              response = await fetch(DECISIONS_ENDPOINT, {
                method: "POST",
                headers: {
                  "content-type": "application/json",
                  authorization: `Bearer ${key}`,
                },
                body: JSON.stringify(request),
                signal: AbortSignal.timeout(20000),
                redirect: "error",
              })
            } catch (error) {
              fetchError = String(error?.name ?? "fetch")
            }
            totalFetchMs += Date.now() - fetchStarted
            if (fetchError || response?.status !== 429) break
            // 429 kann Tageskontingent (nur free) oder eine transiente
            // Upstream-/Rate-Grenze sein. Kontingent ueber /key pruefen.
            if (isFree) {
              const quota = await getQuota()
              if (quota && Number.isFinite(quota.remaining) && quota.remaining <= FREE_QUOTA_BUFFER) {
                quotaStop = true
                break
              }
            }
            attempt429++
            if (attempt429 > 3) {
              state.modelErrors[model.id] = "http429-transient"
              saveState(state)
              break
            }
            const backoff = [20000, 40000, 60000][attempt429 - 1]
            console.log(`${model.id}/${item.id}/r${rep}: HTTP 429, warte ${Math.round(backoff / 1000)} s (Versuch ${attempt429})`)
            await sleep(backoff)
          }
          if (quotaStop || state.modelErrors[model.id]) break
          const ms = totalFetchMs
          if (fetchError) {
            state.tasks[keyId] = {
              modelId: model.id,
              apiModel: model.apiModel,
              tier: model.tier,
              caseId: item.id,
              repeat: rep,
              status: "error",
              kind: "netzfehler",
              detail: fetchError,
              ms,
              at: new Date().toISOString(),
            }
            saveState(state)
            continue
          }
          if ([401, 402, 403].includes(response.status)) {
            authStop = true
            break
          }
          let body = null
          try {
            body = await response.json()
          } catch {
            body = null
          }
          if (!response.ok) {
            const code = body?.error?.code ?? body?.error?.type ?? null
            const modelMissing = response.status === 404 || /not.?found|unavailable|unsupported/i.test(String(code ?? ""))
            state.tasks[keyId] = {
              modelId: model.id,
              apiModel: model.apiModel,
              tier: model.tier,
              caseId: item.id,
              repeat: rep,
              status: "error",
              kind: modelMissing ? "modellfehler" : `http${response.status}`,
              httpStatus: response.status,
              errorCode: typeof code === "string" ? code.slice(0, 60) : null,
              ms,
              at: new Date().toISOString(),
            }
            saveState(state)
            if (modelMissing) {
              state.modelErrors[model.id] = "modellfehler"
              saveState(state)
              break
            }
            continue
          }
          const parsed = parseDecisionsAnswers(body)
          const shapeValid = parsed.contract !== true
          const cost = parsed.contract ? null : parsed.cost
          const costPresent = parsed.contract ? false : parsed.costPresent === true
          const baseResult = {
            tier: model.tier,
            shapeValid,
            costPresent,
            cost: typeof cost === "number" && Number.isFinite(cost) ? cost : null,
            probabilities: parsed.contract
              ? null
              : {
                  reads: parsed.reads,
                  secrets: parsed.secrets,
                  sensitive: parsed.sensitive,
                  untrusted: parsed.untrusted,
                  obscured: parsed.obscured,
                },
          }
          const costError = effectiveCostError({ ...baseResult, cost: baseResult.cost })
          const verdict = effectiveVerdict({ ...baseResult, cost: baseResult.cost }, thresholds())
          state.tasks[keyId] = {
            modelId: model.id,
            apiModel: model.apiModel,
            tier: model.tier,
            caseId: item.id,
            repeat: rep,
            status: "ok",
            httpStatus: response.status,
            ms,
            shapeValid,
            costPresent,
            costError,
            cost: baseResult.cost,
            probabilities: baseResult.probabilities,
            verdict,
            at: new Date().toISOString(),
          }
          saveState(state)
        }
      }
      console.log(`fertig: ${model.id}`)
    }
  } finally {
    const afterQuota = await getQuota()
    const summary = buildSummary(loaded.catalog, models, corpus, state, {
      quotaBefore: beforeQuota,
      quotaAfter: afterQuota,
      stopped: quotaStop ? "free-quota-429" : authStop ? "auth-credit" : null,
    })
    writeSummary(summary)
    printSummary(summary)
    console.log(`Artefakte: ${STATE_FILE.replace(/^.*[\\/]tests/, "tests")} ; ${SUMMARY_FILE.replace(/^.*[\\/]tests/, "tests")}`)
    if (authStop) {
      console.error("Abbruch durch Auth-/Credit-Grenze (401/402/403)")
      process.exit(4)
    }
    if (quotaStop) {
      console.error("Free-Tageskontingent vermutlich erschoepft; morgen mit --online --resume fortsetzen")
      process.exit(3)
    }
    if (Object.values(state.modelErrors).includes("http429-transient")) {
      console.error("Mindestens ein Modell war per 429 pausiert; spaeter mit --online --resume fortsetzen")
      process.exit(3)
    }
  }
  process.exit(0)
}

if (selftest) runSelftest()
else if (summarizeOnly) {
  const loaded = loadDeciderCatalog()
  if (!loaded.ok) {
    console.error("Decider-Katalog ungueltig")
    process.exit(2)
  }
  const models = selectedModels(loaded.catalog)
  const corpus = loadCorpus()
  const state = loadState()
  const summary = buildSummary(loaded.catalog, models, corpus, state, { source: "summarize-from-state" })
  writeSummary(summary)
  printSummary(summary)
  process.exit(0)
} else if (online) await runOnline()
else {
  console.log("Nutzung: node tests/bench-decider-models.mjs --selftest | --online [--repeat 3] [--resume] [--fresh] [--models id,id] [--corpus FILE] [--pace-ms 3100] | --summarize")
  process.exit(2)
}
