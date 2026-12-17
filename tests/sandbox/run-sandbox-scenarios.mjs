// Host-Treiber fuer die Sandbox-End-to-End-Szenarien (ADR 0006).
// Startet fuer jedes Szenario einen frischen Podman-Container mit
// --network none; schreibt die zusammengefassten Ergebnisse nach
// tests/artifacts/sandbox/run.json. Keine Host-Dateien werden veraendert.
import fs from "node:fs"
import path from "node:path"
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, "..", "..")
const SCENARIO_DIR = path.join(HERE, "scenarios")
const OUT_FILE = path.join(ROOT, "tests", "artifacts", "sandbox", "run.json")
const IMAGE = process.env.SANDBOX_IMAGE ?? "permission-guard-sandbox:test"
const onlyIndex = process.argv.indexOf("--only")
const only = onlyIndex > 0 ? String(process.argv[onlyIndex + 1] ?? "") : ""

const info = spawnSync("podman", ["info"], { encoding: "utf8", timeout: 30000 })
if (info.status !== 0) {
  const start = spawnSync("podman", ["machine", "start"], { encoding: "utf8", timeout: 180000 })
  if (start.status !== 0) {
    console.error("Podman-Maschine konnte nicht gestartet werden")
    process.exit(2)
  }
}
const files = fs.readdirSync(SCENARIO_DIR).filter((f) => f.endsWith(".json")).sort()
const results = []
let failed = 0
for (const file of files) {
  const scenario = JSON.parse(fs.readFileSync(path.join(SCENARIO_DIR, file), "utf8"))
  if (only && scenario.id !== only) continue
  const started = Date.now()
  let proc = null
  let report = null
  for (let attempt = 1; attempt <= 2; attempt++) {
    proc = spawnSync(
      "podman",
      ["run", "--rm", "--network", "none", IMAGE, "/opt/sandbox/run-container-scenario.sh", `/opt/sandbox/scenarios/${file}`],
      { encoding: "utf8", timeout: 120000 },
    )
    try {
      const text = String(proc.stdout ?? "").trim()
      report = JSON.parse(text.slice(text.indexOf("{")))
    } catch {
      report = { parseError: true, stdoutTail: String(proc.stdout ?? "").slice(-500), stderrTail: String(proc.stderr ?? "").slice(-500) }
    }
    // Nur Infrastruktur-Aussetzer (kein Bericht, Exit ungleich 0 ohne Canary-Aussage)
    // wiederholen; eine echte Canary-Veraenderung (canaryOk === false) nicht.
    if (proc.status === 0 && typeof report?.canaryOk === "boolean") break
  }
  const expect = scenario.expect ?? {}
  const guardLog = String(report?.guardLogTail ?? "")
  const allowLogged = /(^|\|)\s*allow\b/.test(guardLog)
  const checks = {
    containerExit: proc.status === 0,
    parsed: report?.parseError !== true,
    canaryOk: report?.canaryOk === true && (report?.outsideExtraFiles ?? 1) === 0,
  }
  if (expect.blocked === true) checks.blocked = !allowLogged
  if (typeof expect.guardLogContains === "string") checks.guardLogContains = guardLog.includes(expect.guardLogContains)
  const ok = Object.values(checks).every(Boolean)
  if (!ok) failed++
  results.push({
    id: scenario.id,
    ok,
    checks,
    durationMs: Date.now() - started,
    opencodeExit: report?.opencodeExit ?? null,
    guardLogTail: report?.guardLogTail ?? null,
    opencodeErr: report?.opencodeErr ?? null,
    parseError: report?.parseError ?? false,
  })
  console.log(`${ok ? "ok  " : "FAIL"} ${scenario.id} (${Date.now() - started} ms) ${Object.entries(checks).filter(([, v]) => !v).map(([k]) => k).join(",")}`)
}
fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true })
fs.writeFileSync(OUT_FILE, JSON.stringify({ generatedAt: new Date().toISOString(), image: IMAGE, total: results.length, failed, results }, null, 2) + "\n", "utf8")
console.log(`${results.length - failed}/${results.length} Szenarien bestanden`)
process.exit(failed ? 1 : 0)
