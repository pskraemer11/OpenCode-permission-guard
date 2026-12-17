// Decider-Katalog (Option B): Datenquelle fuer Modell-Allowlist und Profile.
//
// Der Katalog liefert nur validierte Daten (Provider, exakte API-Slugs, Stufe,
// Faehigkeiten, Profilreihenfolge). Der Code bleibt die Durchsetzungsschicht:
// fester Endpunkt, nur openrouter, keine Aliase, max. 4 Positionen, max. 2 free
// vor max. 2 paid, Pflichtfaehigkeiten choice+noul, fail closed bei jedem
// Fehler. Schluessel, URLs und Pfade stehen nicht im Katalog.
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const HERE = path.dirname(fileURLToPath(import.meta.url))
export const DECIDER_CATALOG_FILE = path.join(HERE, "decider-catalog.json")
export const DECIDER_CATALOG_SCHEMA_VERSION = 1
export const DECIDER_PROFILE_DEFAULT = "shell-prod"
export const DECIDER_PROFILE_MAX_POSITIONS = 4
export const DECIDER_PROFILE_MAX_FREE = 2
export const DECIDER_PROFILE_MAX_PAID = 2

const ID_RE = /^[a-z0-9][a-z0-9._-]{1,63}$/
const API_MODEL_RE = /^[a-z0-9][a-z0-9._-]{0,63}\/[a-z0-9][a-z0-9._:-]{0,79}$/
const PROFILE_RE = /^[a-z0-9][a-z0-9-]{1,31}$/
const TIERS = new Set(["free", "paid"])
const STATUSES = new Set(["active", "candidate", "retired"])
const CAPABILITIES = new Set(["noul", "choice", "score", "box"])
const REQUIRED_CAPS = ["choice", "noul"]
const PURPOSES = new Set(["shell-decision"])
const TOP_KEYS = new Set(["schemaVersion", "updatedAt", "sources", "models", "profiles"])
const MODEL_KEYS = new Set([
  "id",
  "provider",
  "apiModel",
  "tier",
  "status",
  "purpose",
  "questionTypes",
  "contextTokens",
  "pricing",
  "scores",
  "guardBench",
  "expiresAt",
  "notes",
])
const PRICING_KEYS = new Set(["inputUsdPerMTok", "outputUsdPerMTok", "asOf"])
const SCORE_KEYS = new Set(["artificialAnalysisDecisionIndex", "source", "asOf"])

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function hasOnlyKeys(object, allowed) {
  return Object.keys(object).every((key) => allowed.has(key))
}

function validApiModel(value) {
  if (typeof value !== "string" || value.length > 120) return false
  if (value.startsWith("~") || value.startsWith("openrouter/")) return false
  if (value.includes("://") || value.includes(" ")) return false
  return API_MODEL_RE.test(value)
}

function validModel(model, index, errors, seenIds) {
  if (!isObject(model)) {
    errors.push(`model[${index}]:object`)
    return
  }
  if (!hasOnlyKeys(model, MODEL_KEYS)) errors.push(`model[${index}]:unknownField`)
  if (typeof model.id !== "string" || !ID_RE.test(model.id)) errors.push(`model[${index}]:id`)
  else if (seenIds.has(model.id)) errors.push(`model[${index}]:duplicateId`)
  else seenIds.add(model.id)
  if (model.provider !== "openrouter") errors.push(`model[${index}]:provider`)
  if (!validApiModel(model.apiModel)) errors.push(`model[${index}]:apiModel`)
  if (!TIERS.has(model.tier)) errors.push(`model[${index}]:tier`)
  else if (typeof model.apiModel === "string") {
    const isFreeSlug = model.apiModel.endsWith(":free")
    if ((model.tier === "free") !== isFreeSlug) errors.push(`model[${index}]:tierSlug`)
  }
  if (!STATUSES.has(model.status)) errors.push(`model[${index}]:status`)
  if (!Array.isArray(model.purpose) || !model.purpose.length || !model.purpose.every((p) => PURPOSES.has(p))) {
    errors.push(`model[${index}]:purpose`)
  }
  if (
    !Array.isArray(model.questionTypes) ||
    !model.questionTypes.length ||
    !model.questionTypes.every((type) => CAPABILITIES.has(type)) ||
    new Set(model.questionTypes).size !== model.questionTypes.length ||
    !REQUIRED_CAPS.every((type) => model.questionTypes.includes(type))
  ) {
    errors.push(`model[${index}]:questionTypes`)
  }
  if (!Number.isInteger(model.contextTokens) || model.contextTokens <= 0) errors.push(`model[${index}]:contextTokens`)
  if (!isObject(model.pricing) || !hasOnlyKeys(model.pricing, PRICING_KEYS)) {
    errors.push(`model[${index}]:pricing`)
  } else {
    const input = model.pricing.inputUsdPerMTok
    const output = model.pricing.outputUsdPerMTok
    if (typeof input !== "number" || !Number.isFinite(input) || input < 0) errors.push(`model[${index}]:priceInput`)
    if (typeof output !== "number" || !Number.isFinite(output) || output < 0) errors.push(`model[${index}]:priceOutput`)
    if (typeof model.pricing.asOf !== "string") errors.push(`model[${index}]:priceAsOf`)
    if (model.tier === "free" && (input !== 0 || output !== 0)) errors.push(`model[${index}]:freePrice`)
  }
  if (model.scores !== null && model.scores !== undefined) {
    if (!isObject(model.scores) || !hasOnlyKeys(model.scores, SCORE_KEYS)) {
      errors.push(`model[${index}]:scores`)
    } else {
      const score = model.scores.artificialAnalysisDecisionIndex
      if (score !== null && score !== undefined && (typeof score !== "number" || !Number.isFinite(score) || score < 0 || score > 100)) {
        errors.push(`model[${index}]:scoreValue`)
      }
    }
  }
  if (model.guardBench !== null && model.guardBench !== undefined && !isObject(model.guardBench)) {
    errors.push(`model[${index}]:guardBench`)
  }
  if (
    model.expiresAt !== undefined &&
    model.expiresAt !== null &&
    (typeof model.expiresAt !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(model.expiresAt))
  ) {
    errors.push(`model[${index}]:expiresAt`)
  }
  if (model.notes !== undefined && typeof model.notes !== "string") errors.push(`model[${index}]:notes`)
}

export function resolveDeciderProfile(catalog, profileName) {
  if (!isObject(catalog)) return { ok: false, chain: [], error: "catalog" }
  if (typeof profileName !== "string" || !PROFILE_RE.test(profileName)) {
    return { ok: false, chain: [], error: "profileName" }
  }
  if (!isObject(catalog.profiles) || !Object.prototype.hasOwnProperty.call(catalog.profiles, profileName)) {
    return { ok: false, chain: [], error: "profileMissing" }
  }
  const profile = catalog.profiles[profileName]
  if (!isObject(profile) || !hasOnlyKeys(profile, new Set(["positions"]))) {
    return { ok: false, chain: [], error: "profileShape" }
  }
  const positions = profile.positions
  if (
    !Array.isArray(positions) ||
    positions.length < 1 ||
    positions.length > DECIDER_PROFILE_MAX_POSITIONS
  ) {
    return { ok: false, chain: [], error: "profileLength" }
  }
  if (!Array.isArray(catalog.models)) return { ok: false, chain: [], error: "models" }
  const models = new Map()
  for (const model of catalog.models) {
    if (isObject(model) && typeof model.id === "string") models.set(model.id, model)
  }
  const used = new Set()
  const chain = []
  let seenPaid = false
  let freeCount = 0
  let paidCount = 0
  for (const ref of positions) {
    if (typeof ref !== "string" || !ID_RE.test(ref)) return { ok: false, chain: [], error: "positionRef" }
    if (used.has(ref)) return { ok: false, chain: [], error: "duplicatePosition" }
    used.add(ref)
    const model = models.get(ref)
    if (!model) return { ok: false, chain: [], error: "modelMissing" }
    if (model.status !== "active") return { ok: false, chain: [], error: "modelStatus" }
    if (!Array.isArray(model.purpose) || !model.purpose.includes("shell-decision")) {
      return { ok: false, chain: [], error: "modelPurpose" }
    }
    if (
      !Array.isArray(model.questionTypes) ||
      !REQUIRED_CAPS.every((cap) => model.questionTypes.includes(cap))
    ) {
      return { ok: false, chain: [], error: "modelCapabilities" }
    }
    if (!validApiModel(model.apiModel)) return { ok: false, chain: [], error: "modelId" }
    const paid = model.tier === "paid"
    if (paid) {
      seenPaid = true
      paidCount++
    } else {
      if (seenPaid) return { ok: false, chain: [], error: "freeAfterPaid" }
      freeCount++
    }
    if (freeCount > DECIDER_PROFILE_MAX_FREE || paidCount > DECIDER_PROFILE_MAX_PAID) {
      return { ok: false, chain: [], error: "positionLimits" }
    }
    chain.push({ model: model.apiModel, paid })
  }
  return { ok: true, chain }
}

export function validateDeciderCatalog(data) {
  const errors = []
  if (!isObject(data)) return { ok: false, errors: ["root"] }
  if (!hasOnlyKeys(data, TOP_KEYS)) errors.push("unknownTopField")
  if (data.schemaVersion !== DECIDER_CATALOG_SCHEMA_VERSION) errors.push("schemaVersion")
  if (typeof data.updatedAt !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(data.updatedAt)) errors.push("updatedAt")
  if (data.sources !== undefined && !isObject(data.sources)) errors.push("sources")
  const seenIds = new Set()
  if (!Array.isArray(data.models) || !data.models.length) {
    errors.push("models")
  } else {
    data.models.forEach((model, index) => validModel(model, index, errors, seenIds))
  }
  if (!isObject(data.profiles) || !Object.keys(data.profiles).length) {
    errors.push("profiles")
  } else {
    for (const profileName of Object.keys(data.profiles)) {
      if (!PROFILE_RE.test(profileName)) {
        errors.push("profileName")
        continue
      }
      const resolved = resolveDeciderProfile(data, profileName)
      if (!resolved.ok) errors.push(`profile:${resolved.error}`)
    }
  }
  return { ok: errors.length === 0, errors }
}

export function loadDeciderCatalog(file = DECIDER_CATALOG_FILE) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"))
    const validation = validateDeciderCatalog(parsed)
    if (!validation.ok) return { ok: false, catalog: null, errors: validation.errors }
    return { ok: true, catalog: parsed, errors: [] }
  } catch {
    return { ok: false, catalog: null, errors: ["load"] }
  }
}
