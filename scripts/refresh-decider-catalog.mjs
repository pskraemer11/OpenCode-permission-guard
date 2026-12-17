// Katalog-Wartung: vergleicht src/decider-catalog.json mit dem Live-Katalog
// der OpenRouter-Decision-Modelle. Standard ist ein Leselauf (--check); mit
// --write werden nur Metadaten bestehender Eintraege aktualisiert (Preis,
// Kontext, AA-Decision-Index aus dem OpenRouter-Spiegel, Ablaufdatum,
// Zeitstempel). Modelle, Profile, Status und Notizen werden nie automatisch
// hinzugefuegt, entfernt oder umsortiert.
//
//   node scripts/refresh-decider-catalog.mjs [--check] [--json]
//   node scripts/refresh-decider-catalog.mjs --write
//   node scripts/refresh-decider-catalog.mjs --input <models.json> [--catalog <file>]
//
// Kein Netz in Tests mit --input; im Netz nur der feste oeffentliche
// OpenRouter-Models-Endpunkt, kein API-Key, keine Rohdatenausgabe.
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { validateDeciderCatalog } from "../src/decider-catalog.js"

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, "..")
const DEFAULT_CATALOG = path.join(ROOT, "src", "decider-catalog.json")
const OPENROUTER_URL = "https://openrouter.ai/api/v1/models?output_modalities=decisions"
const args = process.argv.slice(2)
const writeMode = args.includes("--write")
const jsonMode = args.includes("--json")
const inputIndex = args.indexOf("--input")
const inputFile = inputIndex >= 0 ? args[inputIndex + 1] : null
const catalogIndex = args.indexOf("--catalog")
const catalogFile = catalogIndex >= 0 ? args[catalogIndex + 1] : DEFAULT_CATALOG
if ((inputIndex >= 0 && !inputFile) || (catalogIndex >= 0 && !catalogFile)) {
  console.error("Nutzung: refresh-decider-catalog.mjs [--check] [--write] [--json] [--input <models.json>] [--catalog <file>]")
  process.exit(2)
}
const today = new Date().toISOString().slice(0, 10)

function normalizePriceMillions(value) {
  const n = Number(value)
  if (!Number.isFinite(n) || n < 0) return null
  return Number((n * 1e6).toFixed(6))
}

async function loadLiveModels() {
  if (inputFile) {
    const parsed = JSON.parse(fs.readFileSync(inputFile, "utf8"))
    return Array.isArray(parsed) ? parsed : parsed.data
  }
  if (typeof fetch !== "function") throw new Error("fetch fehlt")
  const response = await fetch(OPENROUTER_URL, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(30000),
    redirect: "error",
  })
  if (!response.ok) throw new Error(`OpenRouter HTTP ${response.status}`)
  const body = await response.json()
  return Array.isArray(body?.data) ? body.data : []
}

function liveView(raw) {
  const prompt = raw?.pricing?.prompt
  const completion = raw?.pricing?.completion
  const aa = raw?.benchmarks?.artificial_analysis?.decision_index
  return {
    id: raw?.id,
    inputUsdPerMTok: normalizePriceMillions(prompt),
    outputUsdPerMTok: normalizePriceMillions(completion),
    contextTokens: Number.isInteger(raw?.context_length) ? raw.context_length : null,
    aaDecision: typeof aa === "number" && Number.isFinite(aa) ? aa : null,
    expiresAt: typeof raw?.expiration_date === "string" ? raw.expiration_date : null,
    canonicalSlug: typeof raw?.canonical_slug === "string" ? raw.canonical_slug : null,
  }
}

function eqNumber(a, b) {
  return typeof a === "number" && typeof b === "number" && Math.abs(a - b) < 1e-9
}

async function main() {
  const catalogText = fs.readFileSync(catalogFile, "utf8")
  const catalog = JSON.parse(catalogText)
  const validation = validateDeciderCatalog(catalog)
  if (!validation.ok) {
    throw new Error(`Katalog ungueltig: ${validation.errors.slice(0, 5).join(", ")}`)
  }
  const rawModels = await loadLiveModels()
  if (!Array.isArray(rawModels)) throw new Error("Antwort enthaelt keine Modellliste")
  const live = new Map()
  let aliasCount = 0
  for (const raw of rawModels) {
    if (typeof raw?.id !== "string") continue
    if (raw.id.startsWith("~")) {
      aliasCount++
      continue
    }
    live.set(raw.id, liveView(raw))
  }
  const catalogByApi = new Map(catalog.models.map((m) => [m.apiModel, m]))
  const drift = []
  const updates = []
  const activeErrors = []
  for (const model of catalog.models) {
    const view = live.get(model.apiModel)
    const severity = model.status === "active" ? "error" : "warn"
    if (!view) {
      drift.push({ model: model.apiModel, field: "missing", severity })
      if (model.status === "active") activeErrors.push(`${model.apiModel}:missing`)
      continue
    }
    const currentInput = model.pricing?.inputUsdPerMTok
    const currentOutput = model.pricing?.outputUsdPerMTok
    if (!eqNumber(currentInput, view.inputUsdPerMTok)) {
      drift.push({ model: model.apiModel, field: "pricing.inputUsdPerMTok", from: currentInput, to: view.inputUsdPerMTok, severity })
    }
    if (!eqNumber(currentOutput, view.outputUsdPerMTok)) {
      drift.push({ model: model.apiModel, field: "pricing.outputUsdPerMTok", from: currentOutput, to: view.outputUsdPerMTok, severity })
    }
    if (model.contextTokens !== view.contextTokens) {
      drift.push({ model: model.apiModel, field: "contextTokens", from: model.contextTokens, to: view.contextTokens, severity })
    }
    const currentAA = model.scores?.artificialAnalysisDecisionIndex ?? null
    if (currentAA !== view.aaDecision) {
      drift.push({ model: model.apiModel, field: "scores.artificialAnalysisDecisionIndex", from: currentAA, to: view.aaDecision, severity })
    }
    const currentExpiry = model.expiresAt ?? null
    if (currentExpiry !== view.expiresAt) {
      drift.push({ model: model.apiModel, field: "expiresAt", from: currentExpiry, to: view.expiresAt, severity })
    }
    if (model.tier === "free" && (view.inputUsdPerMTok !== 0 || view.outputUsdPerMTok !== 0)) {
      drift.push({ model: model.apiModel, field: "tier", from: "free", to: "kostenpflichtig", severity: "error" })
      activeErrors.push(`${model.apiModel}:tier`)
    }
    updates.push({ model, view })
  }
  const missingInCatalog = [...live.values()]
    .filter((v) => !catalogByApi.has(v.id))
    .sort((a, b) => (b.aaDecision ?? -1) - (a.aaDecision ?? -1) || String(a.id).localeCompare(String(b.id)))

  if (writeMode) {
    for (const { model, view } of updates) {
      model.pricing = {
        ...(model.pricing && typeof model.pricing === "object" ? model.pricing : {}),
        inputUsdPerMTok: view.inputUsdPerMTok,
        outputUsdPerMTok: view.outputUsdPerMTok,
        asOf: today,
      }
      model.contextTokens = view.contextTokens
      if (view.aaDecision !== null) {
        model.scores = {
          ...(model.scores && typeof model.scores === "object" ? model.scores : {}),
          artificialAnalysisDecisionIndex: view.aaDecision,
          source: "openrouter-mirror",
          asOf: today,
        }
      }
      if (view.expiresAt) model.expiresAt = view.expiresAt
      else if (Object.prototype.hasOwnProperty.call(model, "expiresAt")) delete model.expiresAt
    }
    catalog.sources = {
      ...(catalog.sources && typeof catalog.sources === "object" ? catalog.sources : {}),
      openrouterCatalog: {
        ...(catalog.sources?.openrouterCatalog && typeof catalog.sources.openrouterCatalog === "object" ? catalog.sources.openrouterCatalog : {}),
        name: "OpenRouter Models API (output_modalities=decisions)",
        fetchedAt: today,
      },
    }
    catalog.updatedAt = today
    const post = validateDeciderCatalog(catalog)
    if (!post.ok) throw new Error(`Katalog nach Update ungueltig: ${post.errors.slice(0, 5).join(", ")}`)
    fs.writeFileSync(catalogFile, JSON.stringify(catalog, null, 2) + "\n", "utf8")
  }

  const report = {
    catalog: path.relative(ROOT, catalogFile) || catalogFile,
    liveModels: live.size,
    aliasesIgnored: aliasCount,
    catalogModels: catalog.models.length,
    drift,
    missingInCatalog: missingInCatalog.map((v) => ({
      apiModel: v.id,
      tier: v.id.endsWith(":free") ? "free" : "paid",
      inputUsdPerMTok: v.inputUsdPerMTok,
      contextTokens: v.contextTokens,
      aaDecision: v.aaDecision,
      expiresAt: v.expiresAt,
    })),
    written: writeMode,
  }
  if (jsonMode) {
    console.log(JSON.stringify(report, null, 2))
  } else {
    console.log(`Katalog: ${report.catalog}; Live ${report.liveModels} Modelle (${report.aliasesIgnored} Aliasse ignoriert), Katalog ${report.catalogModels}`)
    if (!drift.length) console.log("Keine Abweichungen bei vorhandenen Katalog-Modellen.")
    for (const item of drift) {
      const from = item.from === undefined ? "" : ` (${JSON.stringify(item.from)} -> ${JSON.stringify(item.to)})`
      console.log(`  [${item.severity}] ${item.model}: ${item.field}${from}`)
    }
    if (missingInCatalog.length) {
      console.log(`Neue Live-Modelle ohne Katalogeintrag (${missingInCatalog.length}):`)
      for (const v of missingInCatalog) {
        console.log(`  ${v.id} | tier=${v.id.endsWith(":free") ? "free" : "paid"} | $${v.inputUsdPerMTok}/Mio | ctx=${v.contextTokens} | AA=${v.aaDecision ?? "–"} | Ablauf=${v.expiresAt ?? "–"}`)
      }
    }
    if (writeMode) console.log(`Aktualisiert: ${updates.length} bestehende Eintraege; neue Modelle werden nicht automatisch aufgenommen.`)
  }
  if (writeMode) return 0
  return activeErrors.length ? 1 : 0
}

try {
  process.exit(await main())
} catch (error) {
  console.error(`Katalog-Refresh fehlgeschlagen: ${String(error?.message ?? "Fehler")}`)
  process.exit(2)
}
