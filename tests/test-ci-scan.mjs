// Verdrahtungstest fuer den Privacy-/Schluessel-Scan der CI-Workflows.
//
// Geprueft wird nicht eine nachgebaute Kopie, sondern der echte Inline-Block
// aus dem Scan-Schritt in .github/workflows/ci.yml und
// .github/workflows/guard.yml: Der Block wird aus der YAML extrahiert und mit
// bash (GitHub-Default fuer Linux: --noprofile --norc -eo pipefail) in einem
// frischen Fixture-Verzeichnis ausgefuehrt. Er deckt je Workflow ab:
// sauberer Bestand passiert, Treffer (Benutzerpfade und Schluesselformen)
// blockieren mit Exit 1, und weder Markierungswerte noch Scanner-Fehlertext
// gelangen in stdout oder stderr. Ein unlesbares Fixture-Element muss den
// Scan als generischen Fehler blockieren (fail-closed), statt durchzufallen.
//
// Die Markierungswerte sind synthetisch und werden nur zur Laufzeit aus
// Teilen zusammengesetzt, damit diese Datei selbst keine Scan-Muster
// enthaelt (sie ist *.mjs und wird vom CI-Scan erfasst). Kein echter
// Schluessel, kein echter Benutzername, kein echter Pfad.
//
// Ausfuehren (Linux/WSL, wie der Linux-Schritt selbst):
//   node tests/test-ci-scan.mjs
// Unter Windows (Git-Bash) laufen alle Faelle ausser dem POSIX-eigenen
// Unlesbar-Fall; dieser wird dort ausdruecklich als uebersprungen gemeldet
// (Repo-Praezedenz: die POSIX-only-Faelle der Python-Tests mit skipif).

import { spawnSync } from "node:child_process"
import {
  chmodSync,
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

const workflows = [
  {
    id: "ci.yml",
    path: join(repoRoot, ".github", "workflows", "ci.yml"),
    stepName: "Keine Benutzerpfade und keine Schluessel",
    // Bestand: *.py gehoert zum Umfang, die OpenCode-Form verlangt eine
    // Mindestlaenge. Beides wird unten als Gegenprobe festgehalten.
    pyInScope: true,
    ocShortBlocks: false,
  },
  {
    id: "guard.yml",
    path: join(repoRoot, ".github", "workflows", "guard.yml"),
    stepName: "No user paths and no keys",
    // Bestand: *.py gehoert nicht zum Umfang, die OpenCode-Form hat keine
    // Mindestlaenge.
    pyInScope: false,
    ocShortBlocks: true,
  },
]

// Synthetische Markierungen, nur zur Laufzeit zusammengesetzt.
const fakeUser = "exampleuser"
const unixPathMarker = "/" + "Users" + "/" + fakeUser + "/"
const winPathMarker = "C:" + "\\" + "Users" + "\\" + fakeUser + "\\"
const keySkMarker = "sk-" + "A9".repeat(10)
const keyGhpMarker = "ghp_" + "B7".repeat(10)
const keyAkiaMarker = "AKIA" + "C9".repeat(8)
const ocLongMarker = "oc_" + "sk_" + "D8".repeat(4)
const ocShortMarker = "oc_" + "sk_" + "E9".repeat(2)
const lockedName = "locked-" + "probe" + ".md"
const lockedStem = "locked-" + "probe"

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

// Den `run: |`-Block des benannten Schritts woertlich entnehmen.
function extractScanScript(workflowPath, stepName) {
  const lines = readFileSync(workflowPath, "utf8").split("\n")
  const nameIndex = lines.findIndex((line) => line.includes(stepName))
  if (nameIndex < 0) throw new Error(`Schritt "${stepName}" nicht gefunden`)
  const runIndex = lines.findIndex(
    (line, index) => index > nameIndex && /^\s*run:\s*\|\s*$/.test(line),
  )
  if (runIndex < 0) throw new Error(`run-Block nach "${stepName}" nicht gefunden`)
  let indentIndex = runIndex + 1
  while (indentIndex < lines.length && lines[indentIndex].trim() === "") {
    indentIndex += 1
  }
  if (indentIndex >= lines.length) throw new Error("Scan-Block ist leer")
  const indent = lines[indentIndex].match(/^ */)[0]
  const block = []
  for (let index = indentIndex; index < lines.length; index += 1) {
    const line = lines[index]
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

// Git-Bash aus Windows heraus braucht POSIX-Pfade in den Argumenten.
function scriptArgForBash(scriptPath) {
  if (process.platform === "win32" && bashCommand.toLowerCase().endsWith("bash.exe")) {
    return scriptPath.replace(/^([A-Za-z]):\\/, "/$1/").replaceAll("\\", "/")
  }
  return scriptPath
}

// Ein Fall: Fixture schreiben, extrahiertes Skript wie in GitHub ausfuehren.
function runScan(scriptText, files, locked = false) {
  const root = mkdtempSync(join(tmpdir(), "pg-ci-scan-"))
  const fixture = join(root, "fixture")
  const script = join(root, "scan.sh")
  mkdirSync(fixture)
  writeFileSync(script, scriptText)
  try {
    for (const [name, content] of Object.entries(files)) {
      writeFileSync(join(fixture, name), content)
    }
    if (locked) chmodSync(join(fixture, lockedName), 0o000)
    const result = spawnSync(
      bashCommand,
      ["--noprofile", "--norc", "-eo", "pipefail", scriptArgForBash(script)],
      { cwd: fixture, encoding: "utf8", timeout: 20000 },
    )
    return {
      status: result.status,
      stdout: result.stdout ?? "",
      stderr: result.stderr ?? "",
      spawnError: result.error ? String(result.error) : "",
    }
  } finally {
    if (locked) {
      try {
        chmodSync(join(fixture, lockedName), 0o644)
      } catch {
        // Aufraeumen unten meldet einen echten Restfehler ohnehin.
      }
    }
    rmSync(root, { recursive: true, force: true })
  }
}

function expectCase(workflow, label, files, wantStatus, forbidden = []) {
  const result = runScan(workflow.script, files)
  const where = `${workflow.id} ${label}`
  check(
    `${where}: Exit ${wantStatus}`,
    result.status === wantStatus,
    result.spawnError || `status=${result.status}`,
  )
  for (const marker of forbidden) {
    check(
      `${where}: Markierung nicht in stdout/stderr`,
      !result.stdout.includes(marker) && !result.stderr.includes(marker),
      "Markierung in der Ausgabe",
    )
  }
  return result
}

try {
  for (const workflow of workflows) {
    workflow.script = extractScanScript(workflow.path, workflow.stepName)
    const grepLines = workflow.script
      .split("\n")
      .filter((line) => line.trimStart().startsWith("grep "))
    check(
      `${workflow.id}: extrahierter Scan-Block enthaelt zwei Grep-Laeufe`,
      grepLines.length === 2,
      `${grepLines.length} Grep-Zeilen`,
    )
    check(
      `${workflow.id}: kein Grep mit -q (vollstaendiger Lauf)`,
      !grepLines.some((line) => /(^|\s)-[A-Za-z]*q/.test(line)),
      grepLines.join(" ").trim(),
    )
  }

  for (const workflow of workflows) {
    expectCase(workflow, "sauber (.md)", { "clean.md": "hello welt\n" }, 0)

    expectCase(
      workflow,
      "Unix-Benutzerpfad (.md)",
      { "probe.md": `x ${unixPathMarker} y\n` },
      1,
      [unixPathMarker],
    )
    expectCase(
      workflow,
      "Windows-Benutzerpfad (.md)",
      { "probe.md": `x ${winPathMarker} y\n` },
      1,
      [winPathMarker],
    )
    expectCase(
      workflow,
      "Schluesselform sk- (.md)",
      { "probe.md": `x ${keySkMarker} y\n` },
      1,
      [keySkMarker],
    )
    expectCase(
      workflow,
      "Schluesselform ghp_ (.md)",
      { "probe.md": `x ${keyGhpMarker} y\n` },
      1,
      [keyGhpMarker],
    )
    expectCase(
      workflow,
      "Schluesselform AKIA (.md)",
      { "probe.md": `x ${keyAkiaMarker} y\n` },
      1,
      [keyAkiaMarker],
    )
    expectCase(
      workflow,
      "OpenCode-Schluesselform lang (.md)",
      { "probe.md": `x ${ocLongMarker} y\n` },
      1,
      [ocLongMarker],
    )
    expectCase(
      workflow,
      "OpenCode-Schluesselform kurz (.md)",
      { "probe.md": `x ${ocShortMarker} y\n` },
      workflow.ocShortBlocks ? 1 : 0,
      [ocShortMarker],
    )

    // Umfangs-Gegenproben: nicht erfasste Erweiterungen bleiben aussen vor.
    expectCase(
      workflow,
      "Schluessel in .txt (ausserhalb Umfang)",
      { "probe.txt": `x ${keySkMarker} y\n` },
      0,
      [keySkMarker],
    )
    expectCase(
      workflow,
      "Schluessel in .py (Umfang je Workflow)",
      { "probe.py": `x ${keySkMarker} y\n` },
      workflow.pyInScope ? 1 : 0,
      [keySkMarker],
    )

    // Scannerfehler: unlesbares Element -> blockieren, aber nichts ausgeben.
    if (process.platform === "win32") {
      console.log(
        `skip  ${workflow.id} Scannerfehler (unlesbar): nur POSIX/Linux, wie der Schritt selbst`,
      )
    } else {
      const result = runScan(
        workflow.script,
        {
          "clean.md": "hello welt\n",
          [lockedName]: "harmloser Inhalt\n",
        },
        true,
      )
      const where = `${workflow.id} Scannerfehler (unlesbar)`
      check(`${where}: Exit 1 (blockiert)`, result.status === 1, `status=${result.status}`)
      check(
        `${where}: keine Markierung/Dateinamen/Fehlerdetails in stdout/stderr`,
        !result.stdout.includes(lockedStem) &&
          !result.stderr.includes(lockedStem) &&
          !result.stdout.includes("Permission denied") &&
          !result.stderr.includes("Permission denied") &&
          !result.stdout.includes(keySkMarker) &&
          !result.stderr.includes(keySkMarker),
        "Scannerdetails in der Ausgabe",
      )
    }
  }
} catch (error) {
  failed += 1
  console.log(`FAIL  Testaufbau (${error instanceof Error ? error.message : String(error)})`)
} finally {
  console.log(`\n${passed}/${passed + failed} bestanden`)
  process.exit(failed ? 1 : 0)
}
