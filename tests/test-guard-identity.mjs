// Identitaets-Regressionstest fuer den wiederverwendbaren Guard-Workflow.
//
// Geprueft wird der echte Validierungsblock aus
// .github/workflows/guard.yml: Bevor irgendetwas ausgecheckt wird, muss die
// vom Aufrufer gepinnte Workflow-SHA genau 40 hexadezimale Zeichen haben.
// Gueltig heisst: Step-Output wird geschrieben und der Checkout nutzt
// ausschliesslich diesen Output als Revision. Ungueltig (fehlend, zu kurz,
// zu lang, nichthexadezimal, mehrzeilig) heisst: generischer Fehler, Exit 1
// und kein verwertbarer Output. Der Checkout selbst laeuft gegen die feste
// kanonische Guard-Quelle, und nach dem Checkout muss HEAD der erwarteten
// SHA entsprechen.
//
// Warum dynamischer Index: GitHub dokumentiert das workflow_sha-Feld des
// job-Kontexts, der gepinnte Standard-actionlint (1.7.12) kennt die
// Property-Dereferenzierung aber nicht und lehnt sie ab (ebenso den
// Literal-Index). Deshalb steht im Workflow `job[env.<KEY>]`; die
// Env-Variable <KEY> traegt als konstanten Wert den Schluessel exakt
// "workflow_sha". Dieser Test loest genau diese Kette auf und verlangt den
// exakten Wert - kein Direktzugriff, kein toJSON(job), kein vollstaendiger
// Kontext im Env/Log, keine -ignore-Regel in actionlint.
//
// Kein echter Benutzername, kein Geheimnis und keine Job-Kontextwerte in
// diesem Test oder seinen Ausgaben: Der Erwartungs-Owner kommt aus den
// versionierten Paketmetadaten (package.json), nie aus der Origin-URL —
// ein Fork mit eigener Origin darf die feste Quelle nicht veraendern.
// Die Fork-Gegenprobe laeuft als Kindprozess in einer temporaeren Kopie
// mit Fork-Origin; die echte Git-Konfiguration bleibt unveraendert. Der
// kanonische Repo-Name ist ein oeffentlicher Name, SHAs hier sind
// synthetische Wiederholungen bzw. die lokale HEAD-SHA, die nie
// ausgegeben wird.
//
// Ausfuehren: node tests/test-guard-identity.mjs

import { spawnSync } from "node:child_process"
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..")
const guardPath = join(repoRoot, ".github", "workflows", "guard.yml")
const ciPath = join(repoRoot, ".github", "workflows", "ci.yml")
const actionlintPath = join(repoRoot, ".github", "workflows", "actionlint.yml")
const canonicalName = "OpenCode-permission-guard"

let passed = 0
let failed = 0
function check(label, ok, detail = "") {
  if (ok) {
    passed += 1
    console.log(`ok    ${label}`)
  } else {
    failed += 1
    console.log(`FAIL  ${label}${detail ? ` (${detail})` : ""}`)
  }
}

function readLines(path) {
  return readFileSync(path, "utf8").split("\n")
}

// Eigenen Schritt-Block finden (von der name-Zeile bis zum naechsten Schritt).
function stepBlock(lines, stepName) {
  const start = lines.findIndex(
    (line) =>
      /^\s*-\s*name:\s*/.test(line) && line.trimEnd().endsWith(stepName),
  )
  if (start < 0) return null
  let end = lines.length
  for (let index = start + 1; index < lines.length; index += 1) {
    if (/^\s*-\s*name:\s*/.test(lines[index])) {
      end = index
      break
    }
  }
  return { start, lines: lines.slice(start, end) }
}

function blockValue(blockLines, key) {
  if (!blockLines) return ""
  const pattern = new RegExp(`^\\s+${key}:\\s*(.*)$`)
  for (const line of blockLines) {
    const match = line.match(pattern)
    if (match) return match[1].trim()
  }
  return ""
}

// Den `run: |`-Block eines Schritt-Blocks woertlich entnehmen.
function extractRunBlock(blockLines) {
  if (!blockLines) return ""
  const runIndex = blockLines.findIndex((line) => /^\s*run:\s*\|\s*$/.test(line))
  if (runIndex < 0) return ""
  let indentIndex = runIndex + 1
  while (indentIndex < blockLines.length && blockLines[indentIndex].trim() === "") {
    indentIndex += 1
  }
  if (indentIndex >= blockLines.length) return ""
  const indent = blockLines[indentIndex].match(/^ */)[0]
  const block = []
  for (let index = indentIndex; index < blockLines.length; index += 1) {
    const line = blockLines[index]
    if (line.trim() !== "" && !line.startsWith(indent)) break
    block.push(line.slice(indent.length))
  }
  return block.join("\n") + "\n"
}

function findBash() {
  if (process.platform !== "win32") return "bash"
  const candidates = [
    join(process.env.ProgramFiles || "C:\\Program Files", "Git", "bin", "bash.exe"),
    "C:\\Program Files\\Git\\bin\\bash.exe",
    "bash",
  ]
  return candidates.find((candidate) => existsSync(candidate)) ?? "bash"
}

const bashCommand = findBash()

function scriptArgForBash(scriptPath) {
  if (process.platform === "win32" && bashCommand.toLowerCase().endsWith("bash.exe")) {
    return scriptPath.replace(/^([A-Za-z]):\\/, "/$1/").replaceAll("\\", "/")
  }
  return scriptPath
}

// Echten Workflow-Block mit gesetztem Env ausfuehren (GitHub-Bash-Default).
function runBlock(scriptText, env, cwd) {
  const root = mkdtempSync(join(tmpdir(), "pg-guard-identity-"))
  const script = join(root, "block.sh")
  const outputFile = join(root, "github-output.txt")
  writeFileSync(script, scriptText)
  writeFileSync(outputFile, "")
  try {
    const mergedEnv = { ...process.env, GITHUB_OUTPUT: outputFile, ...env }
    if (env.EXPECTED_SHA === undefined) delete mergedEnv.EXPECTED_SHA
    const result = spawnSync(
      bashCommand,
      ["--noprofile", "--norc", "-eo", "pipefail", scriptArgForBash(script)],
      { cwd, env: mergedEnv, encoding: "utf8", timeout: 20000 },
    )
    return {
      status: result.status,
      stdout: result.stdout ?? "",
      stderr: result.stderr ?? "",
      output: readFileSync(outputFile, "utf8"),
      spawnError: result.error ? String(result.error) : "",
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

// Nur fuer die Fork-Gegenprobe: Origin-Owner der (temporaren) Umgebung.
// Niemals die Erwartungsquelle — die kommt aus den Paketmetadaten.
function remoteOwner() {
  const result = spawnSync("git", ["-C", repoRoot, "remote", "get-url", "origin"], {
    encoding: "utf8",
    timeout: 20000,
  })
  if (result.status !== 0) return ""
  const match = String(result.stdout).match(/github\.com[/:]([^/]+)\//)
  return match ? match[1] : ""
}

function githubOwner(url) {
  if (typeof url !== "string") return ""
  const match = url.match(/github\.com[/:]([^/]+)\//)
  return match ? match[1] : ""
}

// Erwarteter Owner ohne Literal im Test und unabhaengig von jeder Origin:
// die versionierten Paketmetadaten nennen ihn an drei Stellen; alle
// drei muessen denselben Owner tragen, sonst gibt es keine Erwartung.
function packageOwner() {
  try {
    const pkg = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8"))
    const owners = [
      githubOwner(pkg.repository?.url),
      githubOwner(pkg.bugs?.url),
      githubOwner(pkg.homepage),
    ]
    if (owners.some((owner) => owner.length === 0)) return ""
    return owners.every((owner) => owner === owners[0]) ? owners[0] : ""
  } catch {
    return ""
  }
}

const forkCounterprobeMode =
  process.env.PG_GUARD_IDENTITY_FORK_COUNTERPROBE === "1"

// Fork-Gegenprobe: temporaere Kopie mit eigener Git-Initialisierung und
// Fork-Origin; die echte Git-Konfiguration wird nicht veraendert. Der
// Kindprozess laeuft derselbe Test in dieser Kopie (Rekursionsschutz
// ueber die Prozessumgebung) und muss gruen bleiben, weil die
// Erwartung aus package.json und nicht aus der Origin kommt.
function runForkCounterprobe(expectedOwner) {
  const root = mkdtempSync(join(tmpdir(), "pg-guard-fork-"))
  const copyRoot = join(root, "repo")
  try {
    const files = [
      "package.json",
      join(".github", "workflows", "guard.yml"),
      join(".github", "workflows", "ci.yml"),
      join(".github", "workflows", "actionlint.yml"),
      join("tests", "test-guard-identity.mjs"),
    ]
    for (const rel of files) {
      const dest = join(copyRoot, rel)
      mkdirSync(dirname(dest), { recursive: true })
      copyFileSync(join(repoRoot, rel), dest)
    }
    const git = (args) =>
      spawnSync("git", args, { encoding: "utf8", timeout: 60000 })
    let step = git(["init", "-q", copyRoot])
    if (step.status !== 0) return false
    step = git(["-C", copyRoot, "add", "."])
    if (step.status !== 0) return false
    step = git([
      "-C", copyRoot,
      "-c", "user.name=counterprobe",
      "-c", "user.email=counterprobe@example.invalid",
      "commit", "-q", "-m", "counterprobe",
    ])
    if (step.status !== 0) return false
    const forkUrl =
      "https://github.com/" +
      ["fork", "owner"].join("-") +
      ".invalid/" + canonicalName + ".git"
    step = git(["-C", copyRoot, "remote", "add", "origin", forkUrl])
    if (step.status !== 0) return false
    const child = spawnSync(
      process.execPath,
      [join(copyRoot, "tests", "test-guard-identity.mjs")],
      {
        cwd: copyRoot,
        env: { ...process.env, PG_GUARD_IDENTITY_FORK_COUNTERPROBE: "1" },
        encoding: "utf8",
        timeout: 300000,
      },
    )
    return (
      child.status === 0 &&
      (expectedOwner.length === 0 ||
        (!String(child.stdout).includes(expectedOwner) &&
          !String(child.stderr).includes(expectedOwner)))
    )
  } catch {
    return false
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

// --- Echte Schritt-Pruefung statt Teilstring-Suche -------------------------
// Qualifiziert ist nur ein Schritt, dessen ausfuehrbares Kommando exakt
// dem geforderten Befehl entspricht (Inline-run oder eine exakte Zeile
// im run-Block; echo/Kommentare/Geruesttext zaehlen nicht), dessen
// Bedingung hoechstens die implizite Erfolgsbedingung ist (fehlend oder
// success()) und der kein continue-on-error (ausser explizit false)
// traegt. Jede andere Bedingung — auch zusammengesetzte False-Ausdruecke
// wie false||false oder scheinbar harmlose Bedingungen — verwirft den
// Pflichtschritt konservativ, statt seine Laufzeitwirkung zu deuten.
const requiredCommands = [
  "node tests/test.mjs",
  "node tests/test-wiring.mjs",
  "node tests/bench-mcp.mjs",
  "node tests/bench-mcp.mjs --change",
  "node tests/test-ci-scan.mjs",
  "node tests/test-guard-identity.mjs",
]

function parseSteps(text) {
  const lines = text.split("\n")
  const steps = []
  for (let start = 0; start < lines.length; start += 1) {
    const nameMatch = lines[start].match(/^(\s*)-\s+name:\s*(.+)$/)
    if (!nameMatch) continue
    const indent = nameMatch[1].length
    let end = lines.length
    for (let index = start + 1; index < lines.length; index += 1) {
      const line = lines[index]
      if (line.trim() === "") continue
      if (line.match(/^\s*/)[0].length <= indent) {
        end = index
        break
      }
    }
    steps.push({ name: nameMatch[2].trim(), lines: lines.slice(start, end) })
    start = end - 1
  }
  return steps
}

function stepInfo(stepLines) {
  let runIndex = -1
  let runIndent = 0
  let runValue = ""
  for (let index = 0; index < stepLines.length; index += 1) {
    const match = stepLines[index].match(/^(\s+)run:\s*(.*)$/)
    if (match) {
      runIndex = index
      runIndent = match[1].length
      runValue = match[2].trim()
      break
    }
  }
  // Anwesenheit zaehlt, nicht nur der Inline-Wert: Ein Schluessel mit
  // leerem, mehrzeiligem oder gefaltetem Wert (Folgezeilen tiefer
  // eingerueckt) ist vorhanden und nicht direkt erkennbar — er darf
  // nicht wie ein fehlender Schluessel behandelt werden.
  const keyInfo = (key) => {
    for (let index = 0; index < stepLines.length; index += 1) {
      const match = stepLines[index].match(/^(\s+)(if|continue-on-error):\s*(.*)$/)
      if (!match || match[1].length !== runIndent || match[2] !== key) continue
      let multiline = false
      for (let next = index + 1; next < stepLines.length; next += 1) {
        const nextLine = stepLines[next]
        if (nextLine.trim() === "") continue
        multiline = nextLine.match(/^\s*/)[0].length > runIndent
        break
      }
      return { present: true, value: match[3].trim(), multiline }
    }
    return { present: false, value: "", multiline: false }
  }
  const commands = []
  if (runIndex >= 0) {
    if (runValue === "" || runValue.startsWith("|") || runValue.startsWith(">")) {
      for (let index = runIndex + 1; index < stepLines.length; index += 1) {
        const line = stepLines[index]
        if (line.trim() === "") continue
        if (line.match(/^\s*/)[0].length <= runIndent) break
        const trimmed = line.trim()
        if (!trimmed.startsWith("#")) commands.push(trimmed)
      }
    } else {
      commands.push(runValue)
    }
  }
  return {
    commands,
    ifInfo: keyInfo("if"),
    continueInfo: keyInfo("continue-on-error"),
  }
}

function stepRunsCommand(step, command) {
  const info = stepInfo(step.lines)
  if (!info.commands.includes(command)) return false
  const canonical = (value) => value.replace(/\s+/g, "").toLowerCase()
  if (info.ifInfo.present) {
    if (info.ifInfo.multiline) return false
    const ifCanon = canonical(info.ifInfo.value)
    if (ifCanon !== "success()" && ifCanon !== "${{success()}}") return false
  }
  if (info.continueInfo.present) {
    if (info.continueInfo.multiline) return false
    const continueCanon = canonical(info.continueInfo.value)
    if (continueCanon !== "false" && continueCanon !== "${{false}}") return false
  }
  return true
}

function wiringFailures(ciText, guardText) {
  const failures = []
  for (const [id, text] of [
    ["ci.yml", ciText],
    ["guard.yml", guardText],
  ]) {
    const steps = parseSteps(text)
    for (const command of requiredCommands) {
      if (!steps.some((step) => stepRunsCommand(step, command))) {
        failures.push(`${id}:${command}`)
      }
    }
  }
  return failures
}

try {
  const guardLines = readLines(guardPath)
  const guardText = guardLines.join("\n")
  const ciText = readFileSync(ciPath, "utf8")
  const actionlintText = readFileSync(actionlintPath, "utf8")

  // --- Exaktes Feld ueber dynamischen Index --------------------------------
  check(
    "guard.yml: kein direkter Property-Zugriff workflow_sha",
    !guardText.includes("job.workflow_sha"),
    "Direktzugriff vorhanden",
  )
  check(
    "guard.yml: kein toJSON(job) und kein continue-on-error",
    !guardText.includes("toJSON(job)") && !guardText.includes("continue-on-error"),
    "verbotener Ausdruck vorhanden",
  )
  const indexMatches = [...guardText.matchAll(/job\[env\.([A-Za-z0-9_]+)\]/g)]
  check(
    "guard.yml: genau ein dynamischer Index job[env.<KEY>]",
    indexMatches.length === 1,
    `${indexMatches.length} Treffer`,
  )
  const keyName = indexMatches.length === 1 ? indexMatches[0][1] : ""
  let keyValue = ""
  let keyLineIndex = -1
  if (keyName) {
    const pattern = new RegExp(`^\\s+${keyName}:\\s*(\\S+)\\s*$`)
    keyLineIndex = guardLines.findIndex((line) => pattern.test(line))
    if (keyLineIndex >= 0) keyValue = guardLines[keyLineIndex].match(pattern)[1]
  }
  check(
    "guard.yml: Env-Schluessel traegt exakt workflow_sha",
    keyValue === "workflow_sha",
    "Schluesselwert abweichend oder Definition fehlt",
  )

  // --- Schritte und Reihenfolge --------------------------------------------
  const validateBlock = stepBlock(guardLines, "Validate workflow identity")
  const checkoutBlock = stepBlock(guardLines, "Checkout permission-guard")
  const verifyBlock = stepBlock(guardLines, "Verify checkout revision")

  check(
    "guard.yml: Validierungsschritt vorhanden",
    validateBlock !== null,
  )
  check(
    "guard.yml: Checkout-Schritt vorhanden",
    checkoutBlock !== null,
  )
  check(
    "guard.yml: HEAD-Abgleich-Schritt vorhanden",
    verifyBlock !== null,
  )
  if (validateBlock && checkoutBlock && verifyBlock) {
    check(
      "guard.yml: Validierung vor Checkout, HEAD-Abgleich danach",
      validateBlock.start < checkoutBlock.start && checkoutBlock.start < verifyBlock.start,
      "Reihenfolge falsch",
    )
    check(
      "guard.yml: Env-Definition steht vor der Validierung",
      keyLineIndex >= 0 && keyLineIndex < validateBlock.start,
      "Reihenfolge falsch",
    )
  }

  const validateId = blockValue(validateBlock?.lines, "id")
  check(
    "guard.yml: Validierungsschritt hat eine id",
    validateId.length > 0,
    "id fehlt",
  )
  const validateExpected = blockValue(validateBlock?.lines, "EXPECTED_SHA")
  check(
    "guard.yml: Validierung liest exakt job[env.<KEY>]",
    keyName.length > 0 && validateExpected === `\${{ job[env.${keyName}] }}`,
    "Ausdruck abweichend",
  )

  const owner = packageOwner()
  check(
    "Paketmetadaten liefern genau einen Owner (Wert wird nicht ausgegeben)",
    owner.length > 0,
  )
  if (forkCounterprobeMode) {
    const originOwner = remoteOwner()
    check(
      "Fork-Gegenprobe: Origin weicht vom Paket-Owner ab",
      originOwner.length > 0 && originOwner !== owner,
    )
  }
  const expectedRepo = owner ? `${owner}/${canonicalName}` : ""
  const checkoutRepo = blockValue(checkoutBlock?.lines, "repository")
  check(
    "guard.yml: Checkout-Repository ist die feste kanonische Guard-Quelle",
    expectedRepo.length > 0 && checkoutRepo === expectedRepo,
    "Quelle abweichend",
  )
  const checkoutRef = blockValue(checkoutBlock?.lines, "ref")
  check(
    "guard.yml: Checkout-ref ist exakt der validierte Step-Output",
    validateId.length > 0 &&
      checkoutRef === `\${{ steps.${validateId}.outputs.sha }}`,
    "ref abweichend",
  )
  check(
    "guard.yml: kein main- oder Fallback-ref am Checkout",
    !checkoutRef.includes("main") && !checkoutRef.includes("||"),
    "Fallback vorhanden",
  )
  check(
    "guard.yml: persist-credentials bleibt false",
    blockValue(checkoutBlock?.lines, "persist-credentials") === "false",
    "abweichend",
  )
  check(
    "guard.yml: HEAD-Abgleich liest denselben Step-Output",
    validateId.length > 0 &&
      blockValue(verifyBlock?.lines, "EXPECTED_SHA") ===
        `\${{ steps.${validateId}.outputs.sha }}`,
    "Ausdruck abweichend",
  )

  const verifyScript = extractRunBlock(verifyBlock?.lines)
  check(
    "guard.yml: HEAD-Abgleich nutzt git rev-parse HEAD",
    verifyScript.includes("git rev-parse HEAD"),
    "Aufruf fehlt",
  )
  check(
    "guard.yml: HEAD-Abgleich gibt keine Werte aus",
    !/echo[^\n]*\$(EXPECTED_SHA|actual)/.test(verifyScript),
    "Werteausgabe vorhanden",
  )

  // --- Bestehende Checks erhalten, neue laaufen in beiden Jobs --------------
  // Geprueft werden ausfuehrbare run-Schritte (exaktes Kommando, keine
  // statisch-falsche Bedingung, kein continue-on-error) — eine blosse
  // Teilstring-Nennung (echo, Kommentar, Beschreibung) genuegt nicht.
  const realFailures = wiringFailures(ciText, guardText)
  for (const id of ["ci.yml", "guard.yml"]) {
    for (const command of requiredCommands) {
      check(
        `Wiring ${id} fuehrt aus: ${command}`,
        !realFailures.includes(`${id}:${command}`),
        "kein qualifizierter Schritt",
      )
    }
  }
  // Negativ-Mutationen nur im Speicher: Werden Aufrufe zu echo umgebaut
  // oder per Bedingung/continue-on-error entwertet, muss dieselbe
  // Pruefung die betroffenen Kommandos verwerfen.
  const echoCi = ciText.replace(
    "run: node tests/test-ci-scan.mjs",
    "run: echo node tests/test-ci-scan.mjs",
  )
  check(
    "Mutation echo (ci): Scan-Aufruf wird verworfen",
    wiringFailures(echoCi, guardText).includes(
      "ci.yml:node tests/test-ci-scan.mjs",
    ),
  )
  const echoGuard = guardText.replace(
    "run: node tests/test-guard-identity.mjs",
    "run: echo node tests/test-guard-identity.mjs",
  )
  check(
    "Mutation echo (guard): Identitaets-Aufruf wird verworfen",
    wiringFailures(ciText, echoGuard).includes(
      "guard.yml:node tests/test-guard-identity.mjs",
    ),
  )
  const continueCi = ciText.replace(
    "run: node tests/test-ci-scan.mjs",
    "run: node tests/test-ci-scan.mjs\n        continue-on-error: true",
  )
  check(
    "Mutation continue-on-error (ci): Scan-Aufruf wird verworfen",
    wiringFailures(continueCi, guardText).includes(
      "ci.yml:node tests/test-ci-scan.mjs",
    ),
  )
  const ifCi = ciText.replace(
    "run: node tests/test-ci-scan.mjs",
    "if: false\n        run: node tests/test-ci-scan.mjs",
  )
  check(
    "Mutation if:false (ci): Scan-Aufruf wird verworfen",
    wiringFailures(ifCi, guardText).includes(
      "ci.yml:node tests/test-ci-scan.mjs",
    ),
  )
  const compoundFalseCi = ciText.replace(
    "run: node tests/test-ci-scan.mjs",
    "if: ${{ false || false }}\n        run: node tests/test-ci-scan.mjs",
  )
  check(
    "Mutation if:false||false (ci): Scan-Aufruf wird verworfen",
    wiringFailures(compoundFalseCi, guardText).includes(
      "ci.yml:node tests/test-ci-scan.mjs",
    ),
  )
  const otherConditionCi = ciText.replace(
    "run: node tests/test-ci-scan.mjs",
    "if: ${{ always() }}\n        run: node tests/test-ci-scan.mjs",
  )
  check(
    "Mutation if:always() (ci): Scan-Aufruf wird verworfen",
    wiringFailures(otherConditionCi, guardText).includes(
      "ci.yml:node tests/test-ci-scan.mjs",
    ),
  )
  const continueCompoundCi = ciText.replace(
    "run: node tests/test-ci-scan.mjs",
    "run: node tests/test-ci-scan.mjs\n        continue-on-error: ${{ false || false }}",
  )
  check(
    "Mutation continue-on-error:false||false (ci): Scan-Aufruf wird verworfen",
    wiringFailures(continueCompoundCi, guardText).includes(
      "ci.yml:node tests/test-ci-scan.mjs",
    ),
  )
  const multilineIfCi = ciText.replace(
    "run: node tests/test-ci-scan.mjs",
    "if:\n          ${{ success() }}\n        run: node tests/test-ci-scan.mjs",
  )
  check(
    "Mutation if mehrzeilig (ci): Scan-Aufruf wird verworfen",
    wiringFailures(multilineIfCi, guardText).includes(
      "ci.yml:node tests/test-ci-scan.mjs",
    ),
  )
  const foldedIfCi = ciText.replace(
    "run: node tests/test-ci-scan.mjs",
    "if: >-\n          success()\n        run: node tests/test-ci-scan.mjs",
  )
  check(
    "Mutation if gefaltet (ci): Scan-Aufruf wird verworfen",
    wiringFailures(foldedIfCi, guardText).includes(
      "ci.yml:node tests/test-ci-scan.mjs",
    ),
  )
  const emptyIfCi = ciText.replace(
    "run: node tests/test-ci-scan.mjs",
    "if:\n        run: node tests/test-ci-scan.mjs",
  )
  check(
    "Mutation if leer (ci): Scan-Aufruf wird verworfen",
    wiringFailures(emptyIfCi, guardText).includes(
      "ci.yml:node tests/test-ci-scan.mjs",
    ),
  )
  const multilineContinueCi = ciText.replace(
    "run: node tests/test-ci-scan.mjs",
    "run: node tests/test-ci-scan.mjs\n        continue-on-error:\n          false",
  )
  check(
    "Mutation continue-on-error mehrzeilig (ci): Scan-Aufruf wird verworfen",
    wiringFailures(multilineContinueCi, guardText).includes(
      "ci.yml:node tests/test-ci-scan.mjs",
    ),
  )
  check(
    "actionlint bleibt Standard 1.7.12 ohne -ignore",
    actionlintText.includes("rhysd/actionlint:1.7.12") &&
      !actionlintText.includes("-ignore"),
    "actionlint-Konfiguration abweichend",
  )

  // --- Echter Validierungsblock ---------------------------------------------
  const validateScript = extractRunBlock(validateBlock?.lines)
  check("guard.yml: Validierungsblock extrahierbar", validateScript.length > 0)
  if (validateScript.length > 0) {
    const fixture = mkdtempSync(join(tmpdir(), "pg-guard-fixture-"))
    try {
      const validLower = "a1".repeat(20)
      const validUpper = "A1".repeat(20)
      const invalidCases = [
        ["fehlend", undefined],
        ["leer", ""],
        ["zu kurz (39)", "a1".repeat(19) + "a"],
        ["zu lang (41)", "a1".repeat(20) + "b"],
        ["nichthexadezimal", "a1".repeat(19) + "gh"],
        ["mehrzeilig (Laenge 40 inkl. Newline)", "a1".repeat(10) + "\n" + "b2".repeat(9) + "c"],
      ]

      for (const [label, value] of [
        ["gueltig klein", validLower],
        ["gueltig gross", validUpper],
      ]) {
        const env = { EXPECTED_SHA: value }
        const result = runBlock(validateScript, env, fixture)
        check(
          `Validierung ${label}: Exit 0`,
          result.status === 0,
          result.spawnError || "Exit abweichend",
        )
        check(
          `Validierung ${label}: Output ist die normalisierte SHA`,
          result.output.trim() === `sha=${value.toLowerCase()}`,
          "Output abweichend",
        )
        check(
          `Validierung ${label}: kein SHA-Wert in stdout/stderr`,
          !result.stdout.includes(value) && !result.stderr.includes(value),
          "Wert in der Ausgabe",
        )
      }

      for (const [label, value] of invalidCases) {
        const result = runBlock(validateScript, { EXPECTED_SHA: value }, fixture)
        check(
          `Validierung ${label}: Exit 1 (blockiert)`,
          result.status === 1,
          result.spawnError || "Exit abweichend",
        )
        check(
          `Validierung ${label}: kein verwertbarer Output`,
          !result.output.includes("sha="),
          "Output vorhanden",
        )
        check(
          `Validierung ${label}: kein Eingabewert in stdout/stderr`,
          !(value && (result.stdout.includes(value) || result.stderr.includes(value))),
          "Wert in der Ausgabe",
        )
      }
    } finally {
      rmSync(fixture, { recursive: true, force: true })
    }
  }

  // --- Echter HEAD-Abgleich gegen dieses Repo (nur lesend) -------------------
  if (verifyScript.length > 0) {
    const headResult = spawnSync("git", ["-C", repoRoot, "rev-parse", "HEAD"], {
      encoding: "utf8",
      timeout: 20000,
    })
    const actualHead = headResult.status === 0 ? String(headResult.stdout).trim() : ""
    check("Lokale HEAD-SHA lesbar (Wert wird nicht ausgegeben)", /^[0-9a-f]{40}$/.test(actualHead))
    if (actualHead) {
      const pass = runBlock(verifyScript, { EXPECTED_SHA: actualHead }, repoRoot)
      check(
        "HEAD-Abgleich mit passender SHA: Exit 0",
        pass.status === 0,
        pass.spawnError || "Exit abweichend",
      )
      const otherSha = "f0".repeat(20) === actualHead ? "0f".repeat(20) : "f0".repeat(20)
      const fail = runBlock(verifyScript, { EXPECTED_SHA: otherSha }, repoRoot)
      check(
        "HEAD-Abgleich mit fremder SHA: Exit 1",
        fail.status === 1,
        fail.spawnError || "Exit abweichend",
      )
      check(
        "HEAD-Abgleich: keine SHA-Werte in stdout/stderr",
        !fail.stdout.includes(otherSha) &&
          !fail.stderr.includes(otherSha) &&
          !fail.stdout.includes(actualHead) &&
          !fail.stderr.includes(actualHead),
        "Werte in der Ausgabe",
      )
    }
  }

  // Fork-Gegenprobe (nur im Elternprozess; das Kind laeuft mit gesetzter
  // Prozessumgebung und prueft dort die abweichende Origin selbst).
  if (!forkCounterprobeMode) {
    check(
      "Fork-Origin-Gegenprobe bleibt gruen (temporaere Kopie)",
      runForkCounterprobe(owner),
      "Kindlauf abweichend",
    )
  }
} catch (error) {
  failed += 1
  console.log(`FAIL  Testaufbau (${error instanceof Error ? error.message : String(error)})`)
} finally {
  console.log(`\n${passed}/${passed + failed} bestanden`)
  process.exit(failed ? 1 : 0)
}
