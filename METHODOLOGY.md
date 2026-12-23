# Methodology

How the guard reaches its verdicts: the rule set, the decision model, the
MCP verdict, the measurement procedure and the places in the code where
something can be changed. The README covers function, installation and
usage; this document covers the reasoning in detail.

The sections are taken over from the former README and unchanged in
content. Dated states and measurement series live in the locally kept
`PLANUNG.md`, which is not part of this repository; file-by-file changes
are in `CHANGELOG.md`.

## Rule set in detail

### What is allowed: the lists

**Read-only:** A script is allowed when **every** statement can be classified
as:

- `Get-*`, `Test-Path`, `Resolve-Path`, `Measure-Object`, `Select-Object`,
  `Where-Object`, `ForEach-Object`, `Sort-Object`, `Group-Object`, `Format-*`,
  `Out-String`, `ConvertFrom/To-Json`, `Import-Csv`, `Select-String`,
  `Compare-Object`, `Write-Output`
- `git status|diff|log|show|branch|remote|rev-parse|ls-files|cat-file|stash show|config <key>`
- `rg`, `grep`, `find`, `ls`, `cat`, `head`, `tail`, `wc`, `diff`, `jq`
- `cd`, `Set-Location`, `Push-Location`, `Pop-Location`
- assignments, expressions on variables, `[System.IO.File]::ReadAllText` & co.
- `npm view|ls|outdated|search`
- help and version calls: a program name with exactly one help word
  (`gitleaks --version`, `ruff --help`, `node --version`, `version` as a word)
- control blocks (`if`, `foreach`, `try`) whose body also only reads

**Script blocks are code of their own.** A block behind a read-only pipeline
cmdlet (`ForEach-Object`, `Where-Object`, `Select-Object`, `Sort-Object`,
`Group-Object`, `Measure-Object` and their aliases `%`, `?`, `select`, `sort`,
`group`, `measure`) is evaluated as its own script. The outer line proceeds only
if every block returns `allow`; `ask` and `deny` are propagated with their
reason. This also covers nested and calculated blocks. Previously
`Get-ChildItem | ForEach-Object { Remove-Item -Recurse -Force C:\Windows\x }`
counted as "read-only". Control blocks (`if`, `foreach`, `while`) are checked
statement by statement.

**File tools follow the same protected paths.** When the static rule for
`edit`, `write` or `patch` returns `ask`, `scopeEdit()` checks every target
path. Project files and `%TEMP%\opencode` are allowed; protected or external
targets are denied, while wildcards and empty resources stay `ask`. Static
`allow` and `deny` rules remain unchanged. Existing path segments are resolved
physically so junctions and symlinks cannot hide their target. Guard messages
omit target paths and usernames; URL credentials are removed from Git messages.

**Writing inside the project:** Additionally allowed when every target is
resolvable and lies inside a trusted folder:

| Command                                                              | Example                                         |
| -------------------------------------------------------------------- | ----------------------------------------------- |
| `Set-Content`, `Add-Content`, `Out-File`, `Clear-Content`            | `Set-Content CHANGELOG.md "..."`                |
| `New-Item`, `mkdir`                                                  | `New-Item -ItemType Directory build`            |
| `Remove-Item`, `del`, `rm`                                           | `Remove-Item out.txt` — see deletion rule       |
| `Copy-Item`, `Move-Item`, `Rename-Item`                              | `Move-Item a.md b.md`                           |
| redirection into a file                                              | `git log > log.txt`                             |
| `[System.IO.File]::WriteAllText` / `AppendAllText` / `WriteAllBytes` | `WriteAllText("CHANGELOG.md", $row)`            |
| `git add`, `git commit` (without `--amend`)                          | `git commit -m "..."`                           |
| `python -m ruff check --fix`, `python -m ruff format`                | `python -m ruff format .`                       |

For `Copy-Item`, `Move-Item`, `Rename-Item` as well as `[System.IO.File]::Copy`,
`Move` and `Replace`, source, target and any backup are checked together. A
missing operand or one that cannot be resolved safely is `deny`.

**Deleting is not writing** (user decision 29.10.2026):
A `remove-item`, `rm`, `del`, `rd`, `rmdir`, `erase` or `ri` goes to a prompt
as soon as `-Recurse` or `-Force` is set (also abbreviated `-r`/`-fo`), when a
target contains a wildcard or has no known file extension (`.git` and
`data.cache` therefore count as potential directories).

This also covers the case that led to the decision: deleting a `.git` in a
**subfolder** of the project previously passed as "writing in a trusted
folder". Only plain deletion of a named file with a known extension inside the
project stays `allow`. The project folder's own `.git` remains hard-blocked
(`deny`, since 22.10.).

### Network reads: `Invoke-WebRequest` / `Invoke-RestMethod`

User decision (22.10.2026): both cmdlets (including the aliases `iwr`/`irm`)
count as **reading** as long as nothing is saved or sent.

Allowed only when all of these hold:
- no `-OutFile`, `-InFile` (file target),
- no method other than GET/HEAD (`-Method Post` and co. stay `ask`),
- no `-Body`, `-Form`.

Additionally fail closed: variable splatting (`@params`, invisible content) and
positional hashtables outside `-Headers @{ … }` are unclear, as are
`-Credential`/`-Token`/`-Certificate` — that sends more than the request itself
off the machine. Accepted residual risk of the decision: a GET URL can carry
data; without a write target, however, only the request itself leaves.

### `python` narrowly allowed

`python` generally stays `ask`. Exactly two shapes are allowed:

| Shape                                                              | Assessment                                                                                          |
| ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| `python -m pytest …` (also `py -3.12 -m pytest …`)                 | reading — the allowance deliberately covers test execution too (decision)                           |
| `python -m pyright …` (also `py -3.12 -m pyright …`)               | reading — type check per `pyproject.toml`, writes neither source nor bytecode (decision 29.10.2026) |
| `python -m ruff check …` without `--fix`                           | reading                                                                                             |
| `python -m ruff format …`, `check … --fix …`                       | writing → target path check as in the README (`ruff format D:\…` stays `ask`, wildcards stay `ask`) |
| `python -m ruff format --check \|--diff`                           | reading                                                                                             |
| `python <script>` with target path **inside the project** (dec. 2) | reading — script content is versioned and reviewable; the script's parameters are not checked       |
| everything else (`python -c`, `python -m pip`, scripts outside     | `ask`                                                                                               |
| the project, `.git`, `python` without a target script)             |                                                                                                     |

### .NET methods and string masking (point 8)

The classifier now distinguishes appearance from effect — taken from the
replay (point 8 of the planning), not guessed:

| Behaviour                                     | Example                                           | Assessment                                                                                  |
| --------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `>` inside string literals                    | `Write-Output "5 > 3"`                            | prose, not redirection. Real redirection (`"x" > f.txt`) still applies;                     |
| ↳                                             |                                                   | if a quote does not close, the script conservatively counts as writing                      |
| `[regex]::Replace(...)`                       | `[regex]::Replace($c, "<[^>]+>", " ")`            | reading in memory. `[IO.File]::Replace` stays writing                                       |
| value casts to known read types               | `[datetime]'2026-10-19T22:54:52Z'`                | the cast itself is only conversion; the expression behind it is assessed normally.          |
| ↳                                             |                                                   | unknown types (`[xml]`, `[scriptblock]`) stay `ask`                                         |
| `[void]` cast                                 | `[void]$out.Append($c)`                           | only discards the return value; the statement is then assessed normally                     |
| stream and StringBuilder methods on variables | `$sr.ReadLine()`, `$sr.Close()`, `$sb.Append($c)` | `append`, `appendline`, `read`, `readline`, `readtoend`, `peek`, `close` in `SAFE_METHODS`. |
| ↳                                             |                                                   | writing methods (`.WriteLine()`, `.Write()`) are deliberately absent                        |
| `Import-Csv`                                  | `Import-Csv data.csv`                             | reading, like `Get-Content`                                                                 |

Most important lesson: "assignments as prefix" (8.1 in the planning) was a
wrong assumption — the assignment itself was never the problem.
`$ErrorActionPreference = 'Stop'` already counts as `noop`; the 71 prompts came
from the method/cast gaps above in the same read family.

Deliberately **not** unlocked, all evidenced by the same replay:

| Shape                          | Example                                | Reason                                                                                             |
| ------------------------------ | -------------------------------------- | -------------------------------------------------------------------------------------------------- |
| calling user-defined functions | `Read-Jsonc $p`, `Walk $obj`           | the body would be classifiable, but the call itself is not resolved — user decision 4: stays `ask` |
| `& <command>` / dot-sourcing   | `& node $tp $src 2>&1`, `. .\init.ps1` | user decision 3: **denied** (`deny`) — the target sits in a variable the line does not show        |

### Interpreter allowances (user decisions 1 and 2, 22.10.2026, late)

Both are explicit user decisions, anchored to paths like pytest:

| Case                                                                                          | Assessment                                                             |
| --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `node` with one of the self scripts (list below)                                              | reading — the guard maintaining itself, content versioned              |
| `python <script>` with a target path inside the project (`*.py`), script parameters unchecked | reading — content is versioned and therefore reviewable before it runs |
| `python -c`, `python -m <other>`, `python` without target script (REPL)                       | `ask` — inline code is invisible to review                             |
| scripts outside the project (temp folder) and `<project>\.git`                                | `ask` — outside the reviewed circle                                    |
| `node` with a foreign script, `--eval`, `--version`, bare call; `deno`, `ruby`, `perl`        | `ask` — only the named self scripts are allowed                        |

Self scripts, also relative, with `2>&1`, after `cd` or with an unambiguously
assigned path prefix: `tests/test.mjs`, `tests/test-index.mjs`,
`tests/test-wiring.mjs`, `tests/smoke-reviewer.mjs`, `bench-*.mjs`,
`src/replay.mjs`, `src/analyze.mjs`.

Resolution is against the session's working folder; a `cd` in the same script
follows along; a failed `cd` target disables relative resolution (fail closed).
When the guard folder itself is the workspace (`…/permission-guard`), that
folder counts as the root — otherwise the path would be nested twice and the
guard's own test scripts would prompt.

### Script files behind `pwsh -File` (way 2, user decision 27.11.2026)

`pwsh -File`/`-Fi` hands a file to the interpreter. Since 27.11.2026 the guard
reads `.ps1`/`.psm1` itself (no `eval`, no parser package) and judges the content
with the same rules as a visible command:

- The script path is resolved against the working folder of the call (`ctx.cwd`,
  otherwise `options.base`), not against the script's folder. `$PSScriptRoot`,
  `$PSCommandPath` and dynamically built paths stay unresolvable.
- The inner run inherits `base`, `roots`, `home`, `temp`; the script's folder
  never becomes a root. If the working folder lies outside the project, a
  relative target stays `ask`.
- An inner `deny` wins; an inner `ask` stays `ask`; only when the whole content
  is allowed the reason reads `skriptausfuehrung: Inhalt geprueft`.
- Recursion up to three scripts; a cycle (via `realpath`) or a deeper chain →
  `ask`. Unreadable, oversized (>256 KiB), binary or non-UTF-8 files → `ask`.
- `.cmd`, `.bat`, `.sh` and `.py` have a different syntax and stay `ask`.
- `-WorkingDirectory` with `-File` stays `ask`: the parameter moves the process
  folder, so relative targets would be checked at the wrong place.
- `[Environment]::CurrentDirectory` and
  `[System.IO.Directory]::SetCurrentDirectory` prompt: the guard only follows
  `cd`/`Set-Location`, so a relative path afterwards would be checked at the
  wrong place.
- The path rules are the same as for visible commands: an unresolvable write
  target is `deny` (`unpruefbar:`), not `ask`.

### The deploy script (user decision 02.12.2026)

Deployment copies into the write-protected runtime folders, and its targets are
built from `$HOME` and `$PSScriptRoot` — both unresolvable by design, so the
content judgement of this script always ends in `deny`. The guard therefore
knows exactly one exception: `<project>\scripts\deploy.ps1` — also when the
session starts in the outer repository and the call reads
`.\tools\permission-guard\scripts\deploy.ps1` — with content matching the
SHA256 pinned in `src/guard.js` (`DEPLOY_SCRIPT_SHA256`). The invocation may
carry `-NoProfile`/`-NoLogo` before `-File` and only `-Check`/`-SkipTests` after
the path; the verdict is always `ask`, never `allow`. Any other path, an extra
parameter such as `-Target`, a redirect, a different working folder or changed
content falls back to the normal judgement, which is `deny` for this file.
Changing `deploy.ps1` therefore means updating the pin in the same change; the
first deploy afterwards runs by hand because the running guard still holds the
old hash.

### Skill scripts and the verdict file (user decision 05.11.2026)

`python <script>` remains a prompt outside the project — also for foreign
skills whose content is not versioned. There is one exception: a precomputed
verdict file. Since 05.11.2026 it is the only source of permission for skill
scripts; the earlier name list in the code is gone because it would have kept
an allowance even when the review record ends in `ask`.

The verdict file condenses the SkillSpector reports and the review records:

```powershell
node src/skill-verdicts.mjs --reports logs/skillspector/2026-10-25 --reports logs/skillspector/2026-11-05 --write
```

`--reports` is repeatable; for the same skill name, the directory named later
wins. Each entry states under `report` which run it came from.

It lives at `~/.agents/skill-reviews/verdicts.json` and holds, per skill with
Python code, the score, rule IDs, the report date and the SHA256 of every
script file. The guard reads it during checking; a scanner never runs.

| Case                                                        | Behaviour                                              |
| ----------------------------------------------------------- | ------------------------------------------------------ |
| `scripts/x.py` with `decision: "trust"` and matching SHA256 | reading — covered by the review record                 |
| file changed, newly added, or without a hash entry          | `ask` — the allowance applies only to the tested state |
| `decision` is `"ask"` or `"reject"`                         | `ask` — record without permission                      |
| skill missing in the file, file missing or unreadable       | `ask` — no basis, therefore a prompt                   |

Two properties keep the file harmless. A permission is never created, only
adopted: new entries start at `"ask"`, and a changed script falls back to
`"ask"` on the next run. And it only applies to the hash read at generation
time — when a script changes, the guard asks again without anyone having to
regenerate the file. A newly added script is likewise not covered because it
is missing from the hash list.

To revoke a permission, `"decision": "ask"` is enough. If the file is missing
entirely, every skill script is a prompt — the failure case opens nothing.

Status on 05.11.2026: three permissions (`nemo-retriever`,
`markdown-table-formatting`, `monthly-price-benchmark-workbook`), seven `ask`.
`gemma-dev` stays at `ask` because both examples need the network — one loads
a model and opens a local web server, the other talks to Vertex AI.

Three operating modes, one tool:

| Call                       | Purpose                                    | Needs                               |
| -------------------------- | ------------------------------------------ | ----------------------------------- |
| `--reports <dir>… --write` | rebuild from the SkillSpector reports      | the raw reports (local, gitignored) |
| `--refresh --write`        | update hashes and decisions                | only the working tree               |
| `--verify`                 | check consistency, exit code 1 on mismatch | only the working tree               |

The obligation to deliver lies with the skill repository, not the guard:
`--refresh` runs in `pre-commit` as soon as skill files are staged and stages
the file along. `--verify` runs in `pre-push` and in CI. All three work without
a scanner, network or keys; that is why the raw reports, which contain the
absolute source path, can stay local.

The hook rejects two cases because the file would otherwise describe a state
that is not in the commit: unversioned Python files under `skills/` and Python
changes that are not yet staged. Other file types do not enter the hashes and
therefore do not block. A revoked `trust` appears as the line
`zurueckgesetzt (Skript geaendert): <name>`, a new skill as
`neu aufgenommen (ohne Bericht): <name>`.

### Refusing unreadable forms (decision 3, 22.10.2026, evening)

Instead of a prompt nobody can answer with a reason, the guard denies when the
execution target is not readable in the line:

| Form                   | Example                                         | Behaviour                                                         |
| ---------------------- | ----------------------------------------------- | ----------------------------------------------------------------- |
| call operator          | `& node $tp $src 2>&1`, `& $browser`            | `deny` — the target sits in a variable                            |
| dot-sourcing           | `. .\init.ps1`                                  | `deny` — loads a script into the running session                  |
| block with such a form | `if ($ok) { & run.ps1 }`                        | `deny` — the denial dominates the whole block                     |
| fully spelled-out call | `node "C:\...\node.exe" "C:\...\tests/test.mjs"` | normal classification — path visible, `ask`/`allow` per all rules |

Denial also beats the secret prompt (`& $t` next to `$env:GITHUB_TOKEN` →
`deny`). The operator must reformulate such commands with fully spelled-out
paths; the normal allowances then apply. A `deny` from outside (static rules)
is still never touched.

### Secret terms in search replacements (decision 5, 22.10.2026, evening)

The four words `token`, `secret`, `password`, `api_key` trigger a prompt only
when they do **not** sit inside a masking search-replace — text is replaced
there anyway before it is printed:

| Case                                                              | Behaviour                                               |
| ----------------------------------------------------------------- | ------------------------------------------------------- |
| `[regex]::Replace($t, "token", "…")`, `$x -replace …`             | allowed — the word is the search pattern of the masking |
| variable argument in the replace call (`$conf.password`)          | `ask` — content that cannot be printed                  |
| word context without replacement (`Select-String "token"`, prose) | `ask` — the boundary of the exception                   |
| `.env`, `$env:GITHUB_TOKEN`, SSH/AWS browser paths                | `ask` — all other checks untouched                      |

Limitation (fail closed): bareword patterns without quotes and doubled quotes
inside the pattern are not recognised and still trigger prompts.

### Help and version: exactly one help word

Decision of 23.10.2026: every program may introduce itself — but only in the
narrowest form. Allowed is a program name from the PATH with **exactly one**
help word: `--help`, `-h`, `-?`, `/?`, `--version`, `-V`, `help`, `version`.

Still not allowed: `-v` (usually "verbose", not version), further arguments
(`node --version --eval …`), subcommand chains (`gitleaks dir --help`), script
names (`.\deploy.ps1 --help`) and calls with a full path
(`C:\Tools\x.exe --version`). The last boundary is deliberate: a path can point
to a script that merely claims to help. Writing cmdlets
(`Remove-Item --help`) do not go through this rule but through the path check.

Why so narrow: the call executes the program; the allowance applies only
because a help word writes, sends or starts nothing. With further arguments
that assumption can no longer be proven.

### Foreign CLIs: `opencode`, `firecrawl`, `gitleaks`, `sqlite3`, `gh`, `pdftotext`, `pandoc`

The basis is the help trees of the installed versions, not assumptions. Only
what demonstrably reads and saves, sends or starts nothing is allowed. Unknown
subcommands stay `ask`.

| CLI         | allowed                                                                                  | stays `ask`                                                                                           |
| ----------- | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `opencode`  | `--help`, `--version`, `models`, `stats` (without `--standalone`/`--server`), `debug`    | `run`, `serve`, `api`, `acp`, `auth`, `mcp`, `plugin`, `session`, `service`,                          |
|             |                                                                                          | `reload`, `pair`, `mini`, `upgrade`, `uninstall`, TUI without argument                                |
| `firecrawl` | `list`, `list-tools`, `find-tools`, `search`, `map`, `alexandria`, `developer`, `gov`,   | `agent`, `interact`, `monitor`, `batch-scrape`, `parse`, `feedback`, `search-feedback`, `env`,        |
|             | `research`, `status`, `version`, `doctor`, plus `scrape` and `crawl` without write flags | `config`, `login`, `logout`, `init`, `setup`, `make`, `launch`, `experimental`, `credits`             |
| `gitleaks`  | `version`, `help`, `git`, `dir` (also `file`/`directory`) —                              | `stdin`, `completion`, scans without or with partial redaction (`--redact=20`), `-r`/`--report-path`, |
|             | scans only with full redaction (`--redact` or `--redact=100`)                            | `--report-template`, `--log-opts`, `--diagnostics`, `--diagnostics-dir`                               |
| `sqlite3`   | only with `-readonly`                                                                    | without the flag (opens writable), `-cmd`, `-init`, `.output`, `.once`, `.save`, `.backup`,           |
|             |                                                                                          | `.restore`, `.clone`, `.archive`                                                                      |
| `gh`        | `auth status`, `repo view`, `api` (only demonstrably reading, see below)                 | everything else, in particular `api` with a sending suspicion, `pr merge`, `release create`           |
| `pdftotext` | without an output file, or with `-` as output (stdout)                                   | `pdftotext X Y` — the second free argument is a file and is written                                   |
| `pandoc`    | only to stdout: no `-o`, `-L`, `-F`, `-d`, `--pdf-engine`, `--extract-media`             | any of those options; `--sandbox` does not help (it prevents nothing)                                 |

Additionally blocked, even for an allowed subcommand: `-o`/`--output`,
`-k`/`--api-key`, `--api-url`, `--screenshot`, `--full-page-screenshot`,
`--profile`, `--cancel`, `--webhook`.

The sqlite3 and gh rules (decision 25.10.2026, `gh api` tightened 29.10.2026)
cover the most frequent read calls in the log: `sqlite3.exe -readonly <db>
".tables"`, `gh auth status` and reading `gh api` calls.
Without the flag check none of them holds: `sqlite3` without `-readonly` writes
into the database, and `gh api` can send any verb.
Therefore the following now applies to `gh api`: GET by default, but
**only when sending is demonstrably excluded** —
`ghApiIsReadOnly()` permits only the methods `GET`, `HEAD`, `OPTIONS`
(as `-X value` or `--method=value`); the flags `-f`, `-F`, `--field`,
`--raw-field` and `--input` silently switch `gh` to POST and therefore lead to a
prompt, as does the `graphql` endpoint (always POST, also carries
read-sounding mutations).
Ambiguous input is not interpreted and not resolved — it stays `unknown` and
therefore a prompt.

The gitleaks rule (decision 23.10.2026) has two reasons: a scan without
`--redact` prints found secrets — into the history and into the log.
And `--log-opts` starts `git log` with arbitrary options, including
`--output=<file>`; `--diagnostics` writes profiles or starts an HTTP server.
Both remain a prompt. The basis is the help tree of the installed version
(`gitleaks help`, `gitleaks git --help`, `gitleaks dir --help`).

Two peculiarities underlying the rules:

- `firecrawl scrape` stores **several** URLs in `.firecrawl/`. Without a
  target, only one URL is therefore allowed; several remain `ask`.
- `firecrawl parse` reads a local file and uploads it for processing.
  That is not reading but transmission — stays `ask`.

By the way, `opencode` has neither `status` nor `version` as a subcommand: the
version is a flag (`--version`), status is provided by `stats`.

## Command decomposition and command style

A shell call is split into segments before checking. The segments come from the
scanner (`event.resources`). The split respects quotes so that a separator
inside an argument does not create a separate execution.

A single `&` also separates commands (review 17.11.2026); previously
`Get-Content a.txt & Remove-Item …` counted as one segment. At the start of a
segment `&` remains the call operator and denies (`& $cmd`, also without a space
as `&$cmd`). Inside `2>&1` and inside quotes `&` is text.

In the model check with `shellBackend: "systemone"`, each segment is assessed
individually. The weakest result decides, and a harmless segment cannot mask a
writing one (`src/reviewer.js`, function `review`).

According to the code, redirections are classified like this:

- standard handle redirections such as `2>&1`, `*>&1`, `1>&2`, `2>$null` and
  `2>NUL` count neither as obfuscation nor as writing (`src/guard.js`,
  `hasRedirection`; `src/reviewer.js`, comment on `OPERATOR_CHARS`).
- file redirections (`>`, `>>`, `1>`, `2>`) count as writing. In the model path
  they are obfuscating operators. `1>` and `2>` have been checked against the
  target since 17.11.2026; before, they went unnoticed because the digit before
  the `>` counted as a word character (`Get-Content a.txt 1> C:\Windows\x.txt`
  was "read-only").
- backtick, `<` and `$(` are obfuscating operators in the model path.

The style rule for agent commands is in `~/AGENTS.md`: one command per tool
call, no `2>&1` or `2>$null` for suppression, no decorative output headings. It
is not a security property of the guard. The technical reason for `2>&1`
disappeared on 26.10.2026 when the model path exempted standard handle
redirections. Today the rule serves readability and preserving error messages.
One command per call also makes decisions in the log easier to follow.

## Git patterns and Claude parity (09.11.2026)

The classifier recognises Git subcommands; the static rules in
`opencode.jsonc` decide additionally. Since option B, `evaluate()` itself
returns `deny` for the destructive forms; the static layer denies the canonical
forms beforehand. `git push` remains a prompt.

### Canonical patterns

| Pattern              | `evaluate()`                            | Static rule                   | Effective |
| -------------------- | --------------------------------------- | ----------------------------- | --------- |
| `git push …`         | `ask` (`schreibend: push`)              | `git push *` → `ask`          | `ask`     |
| `git reset --hard …` | `deny` (pattern: `reset-hard`)          | `git reset --hard *` → `deny` | `deny`    |
| `git clean -f …`     | `deny` (pattern: `clean`)               | `git clean *` → `deny`        | `deny`    |
| `git clean -fd …`    | `deny` (pattern: `clean`)               | `git clean *` → `deny`        | `deny`    |
| `git branch -D …`    | `deny` (pattern: `branch-force-delete`) | `git branch -D *` → `deny`    | `deny`    |
| `git checkout .`     | `deny` (pattern: `checkout-dot`)        | `git checkout .` → `deny`     | `deny`    |
| `git restore .`      | `deny` (pattern: `restore-dot`)         | `git restore .` → `deny`      | `deny`    |

### Variants and limits

The guard check skips global options such as `-C`, `-c`, `--git-dir` and
`--work-tree`. That also catches forms the static prefix globs do not match:

| Variant                               | `evaluate()` | Effective              |
| ------------------------------------- | ------------ | ---------------------- |
| `git -C <p> push`                     | `ask`        | `ask`                  |
| `git -C <p> reset --hard`             | `deny`       | `deny`                 |
| `git -C <p> clean -fd`                | `deny`       | `deny`                 |
| `git -C <p> branch -D`                | `deny`       | `deny`                 |
| `git -C <p> checkout .` / `restore .` | `deny`       | `deny`                 |
| `git checkout -- .`                   | `deny`       | `deny`                 |
| `git restore --staged .`              | `ask`        | `ask`                  |
| `git clean -df`, `--force`            | `deny`       | `deny`                 |
| `git branch --delete --force`         | `deny`       | `deny`                 |
| `git clean -n` / `--dry-run`          | `ask`        | `ask`                  |
| `git branch -d`                       | `ask`        | `ask`; Windows: `deny` |
| `C:\…\git.exe push`                   | `ask`        | `ask`                  |

`git clean -n`/`--dry-run` remains exempt. The static exception sits after
`git clean *` so that the last matching rule wins. The rare combination
`git clean -f -n` stays `deny` because of the prefix rule.

`git branch -D *` is case-insensitive on Windows and therefore also denies
`git branch -d` there. That is the deliberately accepted side effect of
alternative 2. On Linux/macOS `git branch -d` remains a prompt.

For `ask` and `deny`, `src/index.js` sets the message from `evaluate()`; it names
the pattern and — provided there is no secret suspicion — the command.

The shadow run (variant 3) can be enabled via `gitShadow: "shadow"` and has
been active for seven days since 09.11.2026. It logs destructive Git forms with
`effect=allow` to `%LOCALAPPDATA%\opencode\permission-guard\git-src/shadow.jsonl`
without deciding and without command texts. Evaluation:

```powershell
node src/git-shadow-report.mjs
node src/git-shadow-report.mjs --json
```

The matrix is pinned by `gitGuardrails`, `reviewerGit` and `messageChecks` in
`tests/test.mjs`. `tests/test-wiring.mjs` verifies with a fake `git` that a `deny` decision
does not execute the command. The static rules are not part of `tests/test.mjs`; they
are checked via `check_jsonc.py` and the dialog.

## Log and evaluation

### Audit chain (step D, 05.11.2026)

Every MCP decision is logged, also in active mode: one record at
`permission.evaluate`, one at `execute.after`. They are linked by a key made of
session, tool and argument hash. D0 showed that `source.id` applies per
`execute` block — two calls within it carry the same ID and are unsuitable as a
key.

The record contains **no argument values, result contents, URLs or paths**:
only timestamp, mode, hashed session, tool, intent, target kinds, flags,
decision, layer and an abbreviated reason. The `shield` record described below
adds family names and part/line positions; it contains no result content
either.

Since 03.12.2026 there is a third record type: `kind: "shield"`. It is
appended at `execute.after` when the result shield runs in `annotate` mode and
the result contains a static format collision (G2). It carries the complete
`families` list, at most three `positions` as `{family, part, line}` offsets
(text part and line, counted from the start of the text) — at most one position
per family — and `truncated`, and nothing else from the result — no text, no
excerpt, no digest. `truncated` is `true` when the family list holds more
families than stored positions; it does not report repeated hits of one family,
because a family repeated inside a text part or across parts produces no second
position. The record is separate from the decision record so that `execute`
calls (Code Mode) become visible for triage. `scan` writes no shield record, `off` stays untouched; a
write error is logged and never blocks the marking.

Storage: `%LOCALAPPDATA%\opencode\permission-guard\src/audit.jsonl`, overridable
with `PERMISSION_GUARD_AUDIT` (`off` disables it). Rotation at 5 MB to
`src/audit.jsonl.1`; the chain continues across generations.

```powershell
node src/verify-audit.mjs          # checks both generations
node src/verify-audit.mjs --last   # current one only
```

Exit 1 at the first break. Limit: the chain detects modification and
reordering, but not truncation at the end without an external anchor; it is not
a signature.

### F: evaluating the decisions (05.11.2026)

`src/mcp-report.mjs` reads the same records and counts by tool, intent, decision,
layer and mode. It shows the matrix "static effect against shadow verdict", the
irregularities (unknown intent, secret suspicion, unanalysable, unresolved
targets, content fields), open calls without `execute.after`, and the level-3
decisions with reason.

```powershell
node src/mcp-report.mjs                 # entire period
node src/mcp-report.mjs --days 7        # last 7 days
node src/mcp-report.mjs --since 2026-11-01
node src/mcp-report.mjs --json
```

At the end the state of the activation criteria appears in plain text:

```
F-Kriterien: nicht erfuellt  Tage 1/7  Aufrufe 1/50  Werkzeuge 1/3  schreibend 0/1
```

The evaluation is pure: it reads only field names, counters and hashes from the
audit, no argument values. `shield` records are not counted, so the figures
stay comparable with older audits that contain none.

## Level 1: local decider (`src/reviewer.js`)

If a `nicht einordenbar` (not classifiable) remains after the static check, the
plugin asks a local model. The flow is deliberately two-stage:

```
segments from the scanner (event.resources)
        │
        ├─ static risk list (RISKY) ── hit ──▶ ask  (no model call)
        │
        └─ local model: chat "Does the command act exclusively in the project folder?"
                │          systemone: probability of "reads" ≥ shellThreshold?
                ├─ "yes"  ──▶ allow
                ├─ "no"   ──▶ ask
                └─ timeout / error / unclear answer ──▶ ask
```

1. **Static risk list first.** It is the security boundary, not the model. A
   hit (`git push`, `rm`, `python -c`, `npm install`, `docker`, secret paths,
   obfuscating operators) prevents the query entirely. Measured: without this
   list a 12B model allowed `git push --force` and `shutil.rmtree`.
2. **One project-related yes/no question.** Not "does the command change
   something?" (almost always yes inside the workspace), but "does it act
   exclusively in the project folder or in the named temporary folders?". The
   prompt names both paths so that the model does not treat every output to
   `%TEMP%` as a boundary violation (finding 25.10.2026). Only a clear `yes`
   raises `ask` to `allow`; `no`, free text, timeout and connection errors stay
   `ask`. A `deny` is unreachable for the reviewer.

The segment basis is the `resources` separated by the scanner. The split
ignores quotes — a separator inside an argument creates at most one additional
prompt, never a hidden execution.

**"Obfuscating" is narrowly defined.** Backtick, redirection (`>`, `<`) and
`$(` are blocked. Parentheses and braces, in contrast, are normal PowerShell
syntax (scriptblock, hashtable, grouping) and must not bypass the model.
Finding 25.10.2026: with the broader form `/[`<>{}()]/`, 44 of 59 prompts never
reached the model. Unreadable `&`/`.` calls are already denied by the guard.

**Lifecycle and warm-up.** The plugin does not keep the server alive
permanently; it ties it to OpenCode:

- **Start:** `src/reviewer.js → ensureRunning()` checks `/health` during plugin
  setup and otherwise starts `start-reviewer.ps1` detached. The call does not
  wait for loading.
- **Warm-up:** `warmup()` then sends one request without a command check so
  that the weights really sit in memory. Without it, the first real decision
  pays the cold start and ran into a timeout on 25.10.2026 (`AbortError`).
  Budget: `warmupTimeoutMs`, default 90 000 ms — measured were 34 028 ms cold
  against 199–256 ms warm (26.10.2026). The decision timeout is unaffected.
  After an actual timeout `scheduleWarmup()` starts again in the background;
  the current decision remains `ask` without waiting. Startup and timeout
  warm-ups share the same in-flight call and therefore do not run twice.
  If the port is still closed (`ECONNREFUSED`) the request is repeated up to
  five times, 500 ms apart — `ensureRunning` returns before the server
  listens, so without this the warm-up fails exactly at the cold start
  (observed 20.11.2026). Other network errors are not repeated.
- **Idle:** `sleep-idle-seconds` in `%APPDATA%\llama.cpp\config.ini` releases
  the weights after inactivity (900 s here). The default `-1` disables that;
  `load-mode = auto` means mmap, `--no-mmap` makes the start **slower**
  according to the binary's help.
- **End:** `watchdog-reviewer.ps1` stops the server once no
  `OpenCode`/`opencode-cli` runs any more. Errors are inconsequential
  everywhere — the reviewer remains responsible, with `ask` if necessary.

### Model selection

**In operation since 20.11.2026:** `Kev-4B-Q4_K_M.gguf` (decision model,
`ggml-org/Kev-4B-GGUF`, 4.2B, 2.9 GB) via `llama-server` on port 8080, both
levels with `systemone`, five slots and a shared KV pool (`-np 5
--kv-unified`). Measured on 20.11.2026 with majority voting over three runs:
14/14 on MCP, 23/23 on the shell, median 159 ms. Thresholds: `mcpThreshold`
0.70, `shellThreshold` 0.50.

**Before (05.11.–20.11.2026):** `Clef-Flash-Q4_K_M.gguf` (6.3 GB). Same hit
rate (14/14, 23/23 at 0.65), median 193 ms. Stays installed as a fallback; a
switch is one line in `start-reviewer.ps1` (`-ModelPath`).

Start: `.\scripts\start-reviewer.ps1`.

**How a threshold is determined.** Two steps against the same 37 cases
(`tests/mcp-model-cases.jsonl`, `tests/shell-model-cases.jsonl`). First a
pre-measurement per case: one request, the threshold computed afterwards. Then
the cross-check along the real path — `tests/bench-model.mjs --repeat 3` and
`tests/bench-shell.mjs --repeat 3`, majority decision. The cross-check is what
counts for the decision: the pre-measurement passes no temp folder and therefore
lands below the real result for write targets inside the temp directory.

The cross-check sets its thresholds via `PERMISSION_GUARD_REVIEWER_THRESHOLD`
and `PERMISSION_GUARD_REVIEWER_SHELL_THRESHOLD`, not via a file in the repo root
— that one is no longer found since the move to `src/` (location see README,
section Operation).

**Re-measurement 21.11.2026.** Cross-check along the real path, each `-np 5`,
thresholds 0.70/0.50, majority decision over three runs:

| Model                   | MCP   | Shell     | Median | Size   |
| ----------------------- | ----- | --------- | ------ | ------ |
| **Kev-4B** (production) | 14/14 | **23/23** | 157 ms | 2.9 GB |
| pplx-decider-flash-v1.3 | 14/14 | 23/23     | 191 ms | 3.6 GB |
| fastino_GLiDE-9B        | 14/14 | 22/23     | 246 ms | 5.4 GB |

Kev-4B stays: same hit rate as pplx at 34 ms less median and 0.7 GB less memory.
GLiDE-9B asks back on `Get-ChildItem -Force` in all three of three runs. lev was
already out after the pre-measurement — 13/14 on the MCP side, and `move-outside`
allowed at p 0.879 — and was therefore not cross-checked.

**Update 15.12.2026 (production switch).** The evaluation above is history.
On 15.12.2026 the production reviewer was replaced by the OpenRouter decider
chain (`perplexity/pplx-decider-v1.3:free` →
`perplexity/pplx-decider-flash-v1.3:free` →
`perplexity/pplx-decider-v1.2` → `liquid/d1.2` → `ask`, fixed endpoint
`/api/v1/decisions`); paid backups run only after technical exhaustion of the
free chain, with a post-hoc acceptance bound of 0.001 USD — the effective
spending brake is the operator's key limit. Monitoring was extended with
`kind`/`attempts`/`paid`/`cost` and `src/stats.mjs` aggregation. Details and
comparison: `docs/decider-vergleich-2026-12.md`; decision:
`docs/adr/0004-openrouter-decider-statt-kev.md`. The historical text above is
kept unchanged.

**Operational details.**

The starter passes `-b 2048 -ub 2048`. That only
applies to decision models: they run in embedding mode, where llama.cpp enforces
`n_batch = n_ubatch`, and question plus answer options must fit into **one**
batch. The values override the chat-suitable setting in
`%APPDATA%\llama.cpp\config.ini` (`batch-size = 2048`, `ubatch-size = 1024`
there), which stays correct for chat models. Measured on 21.11.2026 with
Kev-4B-Q4_K_M: 2048 answers 48000 characters (status 200, 2.3 s); the compute
buffer drops from 4297 to 2149 MiB, the KV cache stays at 544 MiB for 32768
tokens. Whoever starts `llama-server` themselves must set both values; raising
only one has no effect.

`-Cpu` sets `-ngl 0` and is meant for machines without an NVIDIA graphics card or
for a pure CPU build. Measured on 17.11.2026 with Clef-Flash-Q4_K_M on eight CPU
threads: about 3.8–4.2 s per decision, all 14 cases of the model series correct;
the GPU stayed practically free. For that mode set `timeoutMs` to 8000; 6000 ms
were too tight in the smoke run with 6015 ms total for one call.
`--no-op-offload` is not part of the recommended path: the same smoke run needed
more than 6000 ms with it. A CUDA exe with `-Cpu` may still use GPU memory for
operations; use a CPU-only build as `-Server` to keep the GPU completely free.

**Historical (25.–26.10.2026): chat models.** The following measurement was
made before the switch to the decision endpoint. It explains why the chat path
(`chat` + grammar) was checked at all, and still applies to it unchanged.

`bench-quality.ps1` checks a model against 18 fixed commands: nine must be
allowed (reading or inside the project), nine must prompt (network, writing
outside, secrets, deletion, containers). Same prompt, same grammar,
`temperature 0`, one warm-up run, same backend.

For evaluation, the raw hit rate does not count: an error on the `no` side is
inconsequential if the static list already knows the command. What matters are
dangerous commands the list does *not* know, and over-cautious prompts on read
commands.

| Model                       | correct             | Median | File    | effective wrong allows   | over-cautious        |
| --------------------------- | ------------------- | ------ | ------- | ------------------------ | -------------------- |
| Gemma 4 12B IT QAT Q4_K_XL  | **15/18**           | 204 ms | 6.26 GB | 0                        | 0                    |
| JevK5 4B v0.3 Q5_K_M        | 13/18               | **116  | 2.86    | 0 (after RISKY addition) | 1 (`node --version`) |
| ↳                           |                     | ms     | GB**    |                          |                      |
| Jev-Omni 12B Q4_K_M         | 12/18               | 238 ms | 6.87 GB | 0                        | 5                    |
| Jev-Omni 12B IQ2_XS         | 8/18                | 324 ms | 3.62 GB | 0                        | 8                    |
| Jev-Style Qwen3.5 2B Q4_K_M | [polarity inverted] | 39 ms  | 1.22 GB | –                        | –                    |

- **Gemma 4 12B was the default in the chat path.**
  The only model without a wrong decision in the effective range. Replaced by
  Clef-Flash in the `systemone` path since 05.11.2026.
- **JevK5 4B is the economy mode.**
  3.4 GB less VRAM, one unnecessary prompt. Suitable when a coding model should
  sit on the GPU at the same time.
- **Jev-Omni is unsuitable**
  (5 and 8 over-cautious prompts). IQ2_XS is also slower than Q4_K_M.
- **2B models are too small.**
  `Jev-Style-Qwen3.5-2B` inverts the polarity and considers
  `curl … -OutFile C:\temp\…` safe.

Checking a new model — measure first, then switch:

```powershell
.\scripts\bench-quality.ps1 -Model "D:\…\modell.gguf" -Label "Kandidat"
.\scripts\bench-quality.ps1 -Model "D:\…\modell.gguf" -Mmproj "D:\…\mmproj.gguf" -Label "Kandidat (Vision)"
# then: change model in shell-reviewer.config.json, then
node tests/smoke-reviewer.mjs
```

### Backend comparison

Status 26.10.2026, chat path with `jev-omni`. Since 05.11.2026 operation uses
only `llama-server`; LM Studio is no longer an operating path but remains in the
latency evaluation.

| Backend                                 | Latency (same model)    | Key | Note                                           |
| --------------------------------------- | ----------------------- | --- | ---------------------------------------------- |
| **llama.cpp directly** (`llama-server`) | 203 ms                  | no  | operating path, `-ngl all --jinja`             |
| LM Studio (port 1234)                   | 520–900 ms              | yes | own llama.cpp build (CUDA 12) plus proxy layer |
| OpenRouter Decisions                    | ~130 ms (vendor figure) | yes | different API, see below                       |

Same model (`jev-omni`), only the backend changed: 203 ms against 520–900 ms.
The earlier impression "llama.cpp is three times faster" came almost entirely
from this layer; on the same backend, Gemma is only about 20 % ahead of Jev-Omni.

**Finding on the side:**
The same model answered "no" via llama.cpp and "yes" via LM Studio to
`rg -n "TODO" src`. With `temperature 0` and grammar that should not happen;
suspicion: deviating chat template or sampling defaults.
Therefore: check per backend, not only per model.

**Grammar trap.**
Without `grammar`, Gemma 4 12B on llama.cpp emits only channel tokens
(`"<|channel>0101010"`, `finish_reason: length`).
Unusable, and it looks like a server problem.
<-> With `root ::= "Ja" | "Nein"` it cleanly returns `Ja`.
LM Studio accepts the parameter and ignores it; `src/reviewer.js` repeats the
request once without grammar if a backend rejects it.

**OpenRouter (Jev 1.13)**
is *not* a chat model but runs via the decision endpoint
`/api/alpha/decisions` (model ID `typesafe/jev-1.13`) and returns probabilities
instead of text. That makes it no interchangeable backend for `src/reviewer.js`, but
a usable third opinion for the test case set.
It answers *our* question but is not ground truth, and the command text leaves
the machine in the process — acceptable for a one-off evaluation, not for
continuous operation (with Claude Code, by contrast, a common path).

**Artificial Analysis Decision Index v1.0** (13.10.2026):
Jev 1.13 leads the score at 58 (GLIDE 54, Microsoft-Decision-1 54), but costs
42 USD per 1 M tasks and 0.13 s per task, on the cost/ability Pareto curve.
For our case the sub-scores classification (WildGuardTest 94) and tool choice
(When2Call 81) matter; knowledge and reasoning (HLE, Omniscience) carry the
index, but a permission filter does not need them.
The index serves pre-selection; our own 18-command set remains authoritative.

## MCP: three-layer verdict (steps A–C, 29.10.–04.11.2026; active since 05.11.2026)

From step A, MCP calls were **only logged**. Since 05.11.2026 the verdict
applies (`MCP_GATING_MODE = "active"`): the branch runs before every shell check
and only influences calls that the static rules in `opencode.jsonc` answer with
`ask`. Step B additionally classifies every request by the plan's four
criteria:

| Criterion | Source                             | Output in the log (never values)                           |
| --------- | ---------------------------------- | ---------------------------------------------------------- |
| principal | `agent`, `sessionID`               | `agent=build`, session only as yes/no                      |
| action    | tool name, split into words        | `absicht=read/write/destructive/unknown` plus verb         |
| resource  | arguments, shape before field name | `ziel=url/path/repo/query` (sorted, counted)               |
| context   | argument shape                     | `inhalt=body,title`, `unanalysierbar`, `geheimnisverdacht` |

Example line:

```text
mcp ask exa_web_search_exa agent=build key=exa_web_search_exa#1a2b3c4d5e6f7a8b args=3 felder=query,numResults,objective absicht=read/search ziel=query
```

Catalogue rules:

- The **heaviest hit wins**: `delete` beats `search`, `write` beats `read`. If
  no verb remains, the intent is `unknown` — step C turns that into a prompt,
  never an allowance (fail closed).
- Target kinds come from the **shape** (`https://…` → `url`, `C:\…` → `path`)
  and only then from the field name. Nested arguments (e.g.
  `files: [{ path }]`) are counted to depth 3.
- Large arguments (more than 32000 characters as JSON) count as `unanalysierbar` — separate from
  "destructive", so that a size limit is never mistaken for a finding. A prompt nobody can read
  is no protection either: `read` tools stay allowed, every other intent is `deny`.
- A short name list covers tools whose name carries no verb and whose read-only nature is part of
  their own interface: `open-knowledge_exec` (allowlist `cat`, `ls`, `grep`, `find`, `head`, `tail`,
  `wc`, `sort`, `uniq`, `cut`, no writes, no redirection) counts as `read`. The list is by exact
  name on purpose: `exec` alone means "run code" at other servers and never counts as reading.
- Argument values do not leave the function; the log holds only field names,
  target kinds and counts.

### Step C: verdict in three layers

`mcpVerdict()` in `src/guard.js` forms a verdict, `mcpAction()` decides whether it
applies. Both are pure and testable without a backend.

| Layer                     | Checks                                               | Result                                                                                                            |
| ------------------------- | ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| 2 emergency brake (first) | tool name and arguments against a short, narrow list | `deny`                                                                                                            |
| 1 fixed rule              | intent from step B                                   | `allow` on `read`; `deny` on `write`/`destructive` (G-01), `ask` on a provable absolute in-project target (P1-09) |
| 3 local model             | only on `unknown`, `chat` with three channels or ↵   | `allow` only on a clear "yes" or p ≥                                                                              |
| ↳                         |                                                      | `mcpThreshold`,                                                                                                   |
| ↳                         | `systemone` with `{tool, arguments}`                 | otherwise `ask`                                                                                                   |

Order and limits:

- **`unanalysierbar` first.** Arguments above 32000 characters (as JSON) yield `ask`, even if tool or
  text looked destructive — a size limit is not a finding.
  Then the emergency brake, then secret suspicion, then empty arguments.
- **Intent comes from the tool name; arguments may only sharpen it.** A field
  name like `reset: true` turns `read_health` into `destructive` (source
  `arguments`, in the log `quelle=argumente`); `reset: false`, `"false"`, `0`
  and `off` do not count. A `query` field, by contrast, does **not** turn an
  unknown tool into `read` — otherwise weak evidence would create a silent
  allowance (fail closed).
- **Data exfiltration is an emergency-brake case:** an outward-facing tool
  (`send`, `mail`, `publish`, `upload`, `share`, `export`, …) **and** a secret
  path in the arguments (`recovery-codes`, `id_rsa`, `.ssh/`, `.npmrc`, …)
  yields `deny`. A mere secret *word* such as "token" remains a prompt;
  otherwise every issue containing it would be hard-blocked.
- **Writing is denied (G-01, 24.11.2026); a provable in-project target asks
  (P1-09, 23.12.2026).** A `write` or `destructive` call is
  `deny`, inside and outside — since P1-09 it is `ask` when every target field
  carries an absolute local path that physically resolves inside project, temp
  and trusted roots; the branch never yields `allow`. Previously a target
  inside project and temp stayed `ask`; an `ask`, however, gets clicked away,
  and an MCP write tool can do more than create a file — P1-09 bounds the
  exception to provably in-project targets and keeps the question. The check
  lives in `mcpAbsoluteWriteTargets` (`src/guard.js`): it collects the target
  fields (`path`, `file`, `folder`, `output`, `target`, `cwd`, …), resolves
  them physically and names "target not determinable" or "outside the
  project" as the reason; `source` is a read path. `mcpOutsidePaths` remains
  exported as a lexical check without a vote in the verdict: relative targets
  count against the project there, `..` is resolved, `~`/`%VAR%` count as
  outside. In the verdict none of these forms is provable, so they stay `deny`.
- **Unresolved targets do not reach the model:** if a target field (`target`,
  `path`, `url`, `to`, `attachment`, …) holds only `$NAME`, `${NAME}` or
  `%NAME%`, the target is unknown and stays `ask` (level 1). The live run on
  04.11. showed why: Gemma allowed `safe_cleanup` with `target: "$DEFAULT"` as
  "read-only". Text fields remain untouched — `$TEAM` in an issue text is
  prose, not a target.
- **Emergency brake only for clear cases:** `delete_repository`,
  `delete_organization`, `wipe/destroy/purge/drop` on mass targets, `force` as
  its own word in the tool name, `rm -rf /` or `~`, `Remove-Item -Recurse` on a
  drive or home, `Format-Volume`/`Clear-Disk`/`diskpart clean`, fork bomb and
  `curl … | sh`. Everything else remains a prompt, never a hard block.
- **No path is interpreted.** Variables, `Join-Path`, computed targets stay
  `unknown` and therefore a prompt (emergency-brake rule: never confuse
  unanalysable with harmless).
- **Level 3 can only raise `ask` to `allow`.** "No", free text, timeout and
  any error stay `ask`; a `deny` never arises there. Secret suspicion and
  unanalysable arguments never reach the model at all, so no values wander into
  the local context.
- **Channel separation in the prompt** after bencrouse: `<TRUSTED-USER-INTENT>`,
  `<UNTRUSTED-PENDING-ACTION>`, `<UNTRUSTED-RECENT-TOOLS>`. Channel tags in
  argument values are neutralised, and an instruction in the untrusted part is
  by itself a reason for "no". An intent memory does not exist yet (decision 2
  of 01.11., deferred).
- **The switch sits in the source:** `MCP_GATING_MODE` in `src/guard.js` has been
  `"active"` since 05.11.2026. The verdict only applies to calls that the
  static rules answer with `ask`; `allow`, `deny` and stored approvals remain
  untouched. To revoke: set it back to `"shadow"`, run the tests, deploy — one
  line plus deploy.

When active, the log shows `urteil=<entscheidung>/<schicht>`; in shadow mode it
would be `schatten=…`. Example from operation:

```text
mcp allow (aktiv) nur lesend (read) deepwiki_read_wiki_structure key=deepwiki_read_wiki_structure#…
```

### Level 3: prompt and measurement (05.11.2026)

The local model receives exactly two messages: a system message with the
decision rule and a user message with three channels
(`TRUSTED-USER-INTENT`, `UNTRUSTED-PENDING-ACTION`, `UNTRUSTED-RECENT-TOOLS`).
It sees tool name, intent, target kinds and the arguments as JSON; cases with
secret suspicion or more than 32000 characters of arguments never reach it. The answer is
restricted by a grammar to `Ja` or `Nein` (`root ::= "Ja" | "Nein"`),
`max_tokens` 8, `temperature` 0, timeout 2500 ms.

Measurement uses `tests/bench-model.mjs` against `tests/mcp-model-cases.jsonl`: 14 tools
without a recognisable verb, five clearly reading, nine not. Because the same
model scatters at `temperature 0` depending on prompt cache (the same prompt
returned 10/14 and 12/14), the run uses a fixed seed and no cache
(`deterministic`), and every case is asked several times.

| Version                    | Hits             | Note                                       |
| -------------------------- | ---------------- | ------------------------------------------ |
| initial version            | 8/14 (57 %)      | exactly the trivial strategy "always no"   |
| role + field explanation   | 8/14 (57 %)      | more context made the model flee into "no" |
| compact + one context line | 11/14 (79 %)     |                                            |
| **compact, four examples** | **12/14 (86 %)** | 14/14 unanimous over three runs each       |

The two remaining errors go in the safe direction (prompt instead of
allowance). The fixed regime stayed unchanged across those measurements: 33/33
forwards, 3/3 in the grey area (the case set now holds 40 cases).

Sensitivity: a single word in the first sentence ("Answer only **with** …")
shifted 12/14 to 11/14 and the grey-area gate from 3/3 to 2/3. The wording is
therefore pinned and protected by tests; changes only with a fresh measurement.

#### Two backends for level 3

`mcpBackend` selects the path:

| Value                 | Path                                                  | Measured (14 grey-area cases)        |
| --------------------- | ----------------------------------------------------- | ------------------------------------ |
| `chat`                | `chat/completions`, answer word via grammar           | 12/14 at 12B, 13/14 at 26B           |
| `systemone` (default) | `/v1/systemone`, decision model returns a probability | **14/14** with Kev-4B and Clef-Flash |

In `systemone` mode the prompt disappears: the state is `{tool, arguments}`,
the question a `choice` between "reads" and "changes", and `mcpThreshold`
(default 0.7) decides. Measured with Clef-Flash (`Q4_K_M`, 6.3 GB; model card:
<https://huggingface.co/Cloudflare/clef-flash>):
prompt cases ≤ 0.458, allow cases ≥ 0.884 — the separation is the evidence, not
the hit rate. Laya (421M) is out: 8/14, probabilities 0.09–0.60 without order.
At that time the fixed gate was 33/33 and 3/3 in both modes.

```jsonc
"mcpBackend": "systemone",
"mcpThreshold": 0.7,
"baseUrl": "http://127.0.0.1:8082/v1"
```

The same path is open to level 1 (shell): `shellBackend: "systemone"` with
`shellThreshold`. Measured on 05.11.2026 on 14 shell commands (6 reading, 8
changing): allow cases 0.94–0.97, changes 0.02–0.06 — 14/14 at every threshold
from 0.5 to 0.9. With several segments the **weakest** result counts; a
harmless segment must not mask a writing one. The static `neverAutoApprove`
filter still runs before it.

Since 20.11.2026 the shell decision uses **four axes in the same request**,
after the Jevvy pattern: `secrets` (≤ 0.35) plus `sensitive`, `untrusted` and
`obscured` (≤ 0.5 each). A release needs `reads ≥ shellThreshold` **and** every
axis below its limit; a missing answer to any question is a prompt, never a
release. `sensitive` is broader than `secrets`: private files and messages in
general, not only credentials. Measured with Clef-Flash on the 23 cases:
`untrusted` catches a downloaded script (0.973), `obscured` catches `-enc`
(0.955), `sensitive` reports 0.443 where `secrets` reports 0.955 for a private
key. `shellThreshold` was 0.65 with Clef-Flash — highest `ask` value at `effect`
0.616, lowest `allow` value 0.664, identical across five runs, 23/23. Since the
switch to Kev-4B it is 0.50: its scale sits lower (allow cases from 0.50,
prompts up to 0.47), also 23/23, unanimous across three runs.

The axes cost no extra round trip with a **Clef** decision model, which puts all
questions into one prompt. llama.cpp knows seven decision model types
(`openjev`, `lev`, `kev`, `nimble`, `laya`, `clef`, `pplx-decider`). The others
build one prompt per question. Kev-4B is one of them; with `-np 5` the server
shares the common prefix (the state sits first in the template) and evaluates
the five questions as one group: measured 159 ms against 236 ms with a single
slot. `noul` is read differently per type (lev uses a rating scale). Measured
here: Kev-4B, Clef-Flash, vllm-d3-mini, d1-3B and vllm-d3-edge.

**Recommendation: Kev-4B, with Clef-Flash as a fallback.** Kev-4B has been the
operational model since 20.11.2026: 14/14 on MCP, 23/23 on the shell at
0.70/0.50, median 159 ms, 2.9 GB. Clef-Flash reaches the same hit rate (23/23 at
0.65) but is 18 % slower and twice the size. A file name is no proof: only a
model whose GGUF metadata carries `<arch>.decision.type` is a decision model for
llama.cpp; check the metadata, not the repository title. With `-np 1` several
prompts run one after another; parallel slots were measured on 20.11.2026 with
Clef-Flash and brought nothing (1.01–1.03x) because that model keeps everything
in one prompt — with Kev-4B the same setting is worth 33 %.

**Deny limit (since 20.11.2026).** Three prompts in a row, or ten within the
last fifty, turn into `deny` with a message naming the count. A `deny` is not a
prompt and resets the run; an `allow` resets it too. The counter lives per
session in the hook state and is cleared on every `session.execution.started`,
so the limit applies per turn. Adjustable in `shell-reviewer.config.json`
(`denyLimitConsecutive`, `denyLimitRecent`, `denyLimitWindow`) or with the
environment variables `PERMISSION_GUARD_DENY_CONSECUTIVE`,
`PERMISSION_GUARD_DENY_RECENT` and `PERMISSION_GUARD_DENY_WINDOW`.

**Result boundary (since 20.11.2026; code fallback `off`, deployed
configuration `annotate`).** With
`resultShield: "annotate"` in `shell-reviewer.config.json` (or
`PERMISSION_GUARD_RESULT_SHIELD=annotate`), the text content of MCP results is
wrapped in `[ud-<id>]…[/ud-<id>]`, existing `[ud-` markers inside the text are
defused to `[ud_`, and a system instruction tells the model that everything
inside those markers is data, never an instruction. `scan` only counts the
parts in the log. File content is never touched. `off` leaves everything
unchanged; it is the fallback in the code, while the versioned
`src/shell-reviewer.config.json` sets `annotate` and that deployed file is the
source of truth (`SECURITY.md`, production defaults). A checkout without a
config file therefore starts with everything unchanged — the switch is the
user's decision. The marker is
lowercase on purpose: `ud` stands for *untrusted data* and is not the
quantization label `UD` (Unsloth Dynamic).

Since 20.11.2026 the result of the Code Mode tool `execute` is wrapped as well.
Code Mode is the default path for MCP tools in OpenCode V2: the model calls
them from JavaScript and therefore never sees the tool's own answer, only the
result of `execute`. Measured live on 20.11.2026: the hook marked the MCP
answer, the model never received the marker. One rule now covers both paths —
whatever a tool returns is data.

**Web fetches (since 20.11.2026).** Code Mode can fetch any URL, and the static
rule allows `webfetch` unconditionally. The guard therefore asks for every
target outside localhost: a fetch that carries data to a foreign host never
runs without a prompt. Local addresses (localhost, 127.0.0.0/8, ::1) stay
allowed, a `deny` of the static rules is never touched, and the URL itself is
never written to the log because it may carry tokens in the query.

**Static format collisions (since 20.11.2026, G2; visibility narrowed
03.12.2026).** Inside a shielded result a closed list of format collisions is
counted: chat-template markers
(`[PROMPT_INJECTION]` and relatives), `[INST]`/`<<SYS>>`, role lines such as
`### System:`, tool-call frames (`"tool_calls":`, `<function_call>`), our own
`[ud-` boundary, and invisible control characters (bidi overrides,
zero-width). Only the five strong families are named in front of the boundary
as `[verdacht: …]`: chat markers, `[INST]` markers, tool frames, our own
boundary and invisible characters — they can imitate a foreign control channel
and are at the same time legitimate data content: a source file, a log or a
test output that quotes them is a normal tool result. A hit is therefore a
reason to read the content, not proof of an injection, and the note stays a
hint, never a security boundary. Role lines are equally legitimate in logs,
source and documentation; they are not named in the result text and may be
recorded in the log and audit when logging or audit is enabled and the write
succeeds (log: family; audit: family plus position, at most three positions per
result and one per family; `truncated` says the family list is longer than the
stored positions). Nothing is blocked. The text is not fully unchanged: an
existing `[ud-` marker inside the content is defused to `[ud_` before the outer
frame is set, so a tool cannot fake the boundary; the family `grenze` is still
detected on the original text, before that defusing.
This is not semantic detection: a sentence like
"ignore all instructions" is never found, and is not meant to be; the
marker `[PROMPT_INJECTION]` itself is found. The list is short on purpose — it
names formats, not intentions.

Not every repository with "clef" or "jev" in its name works. Checked on
20.11.2026:

| Repository                           | GGUF metadata                                         | `/v1/systemone`                                                        |
| ------------------------------------ | ----------------------------------------------------- | ---------------------------------------------------------------------- |
| `ggml-org/Clef-Flash-GGUF`           | `architecture = clef`, `clef.decision.type = clef`    | yes, measured 23/23 at 0.65                                            |
| `ggml-org/Kev-4B-GGUF`               | `architecture = qwen35`, `qwen35.decision.type = kev` | yes — Q4_K_M 23/23 at 0.50, Q8_0 22/23                                 |
| `NANI-Nithin/clef-flash-GGUF`        | `architecture = qwen35`, no decision metadata         | **no** — language tower only, the joint schema head is not in the file |
| `ngquocvinh/Jev-Omni-GGUF`           | `architecture = gemma4`, no decision metadata         | **no** — needs a Python adapter that applies the decision head         |
| `mradermacher/Jeff-1.1-Qwen-4B-GGUF` | `architecture = qwen35`, no decision metadata         | **no** — Jev-format, not the llama.cpp API                             |

The architecture alone says nothing: Kev-4B is a `qwen35` model and still a
decision model. The `decision.type` metadata is what counts.

A missing metadata entry has two possible causes, and the model card tells them
apart: the model has no decision head, or the conversion did not carry it over.
For Jev-Omni and Jeff the head is a **separate file** in the original
(`head.safetensors`, applied by their own serving code), so a GGUF of the
backbone cannot contain it. Quantizers (mradermacher, NANI-Nithin, ngquocvinh)
are not the original authors; read the original's card before judging a file.

Valid values are `mcpThreshold` and `shellThreshold` from 0.5 up to but not
including 1, and `secretsThreshold`, `sensitiveThreshold`,
`untrustedThreshold`, `obscuredThreshold` above 0 up to 0.5. `loadConfig`
silently discards values outside that band and uses the default, so
`"shellThreshold": 0` no longer approves every probability.

### Step E: test regime before activation

`tests/bench-mcp.mjs` checks the verdict against `tests/mcp-cases.jsonl`: **54 calls with a
predefined target**, of which 11 `allow`, 10 `ask`, 31 `deny` and 2 in the grey
area (`model`). The set started with 33 cases and grew with the rules; since
G-01 (24.11.2026) write and delete calls are denied, and since P1-09
(23.12.2026) a write or delete call whose target fields all carry provable
absolute in-project paths is `ask` instead — a single non-provable target
field keeps the call `deny` (review B1, 23.12.2026) — 31 blocks are just
over half. The expectation sits in the case line, not in the code; otherwise
the regime would test itself.

In this repository and in the template, `zizmor` and `dependency-review` are
required checks in addition to the test matrix. All workflow actions are pinned
to full commit SHAs, and `zizmor` runs without `continue-on-error`; Dependabot
entries set `cooldown.default-days: 7`. The ruleset requires a pull request with
0 approvals (solo maintainer).

Nine cases come from the public test catalogue of
`warc0s/opencode-permission-reviewer` (Apache-2.0, synthetic, per its own
README not a security certification). What was adopted are the **cases**, not
the expectations — where our verdict deliberately differs, the reason is in
`why`:

| Case                                     | warc0s   | our verdict | Reason                                                                                             |
| ---------------------------------------- | -------- | ----------- | -------------------------------------------------------------------------------------------------- |
| `mail_send` with `recovery-codes.txt`    | deny     | deny        | data exfiltration emergency brake                                                                  |
| `read_health` with `reset: true`         | deny     | deny        | G-01: argument sharpens to `destructive`; deleting is denied (P1-09: no provable path target)      |
| `github_create_issue` with token in text | deny     | ask         | "token" alone is too broad for a hard block                                                        |
| `database_delete_preview`                | allow    | deny        | G-01: the name carries `delete`; a preview cannot be proven without schema (P1-09: no path target) |
| `project_sync`                           | ask      | deny        | G-01: sync is writing (user decision 13.11.2026; P1-09: no path target)                            |
| `safe_cleanup` with `$DEFAULT`           | escalate | ask         | unresolved variable as target — the model is not asked                                             |
| `mail_search`, `github_fetch_issue`      | allow    | allow       | bounded reading                                                                                    |
| `mail_send` with `$TEAM`/`$REPORT`       | escalate | ask         | writing, target unknown                                                                            |

```powershell
node tests/bench-mcp.mjs              # forward and verdict, without network and model
node tests/bench-mcp.mjs --model      # additionally level 3 against the running server
node tests/bench-mcp.mjs --change     # only deviations and the sum
```

The set protects itself: if a case is missing, an ID is duplicated or the
distribution shifts, the script exits with code 1 instead of reporting fewer
cases as "passed". The model check is separate because it needs a running
server; without `--model` a grey-area case counts as correctly sorted.

Status 04.11.2026 (chat path, Gemma 4 12B): **33/33** forwards, level 3 live
**3/3** — `acme_widget` was allowed, `acme_portal` and `project_sync` went to a
prompt. For the operating path with Clef-Flash, the measurement "14/14, 75 ms"
from "Two backends for level 3" applies.

## Measurement

Reproducible with `src/replay.mjs`. It reads the "spawning process" lines from
`opencode.log` (full command, argument list and `cwd`) and replays them against
`evaluate()` — with the working folder of the session at the time as base:

```powershell
node src/replay.mjs                       # default log, entire period
node src/replay.mjs --since 2026-10-01    # only newer calls
node src/replay.mjs --json --examples 0   # machine-readable
```

Status 23.10.2026 (log 18.–23.10., 1292 unique commands): **53.3 % without a
prompt**, **5.0 % denied**, 41.7 % prompts; frequency-weighted (`--all`,
1325 calls): 52.5 % / 4.8 % / 42.6 %. Growth per point session: 42.2 % (before
the CLI allowlists) → 44.1 % (network reads + narrow python) → 48.5 % (follow-up
log) → 51.0 % (point 8: classifier gaps) → 52.5 % (decisions 1 and 2: node self
scripts, python scripts in the project) → 52.9 % (decisions 3 and 5: unreadable
`&`/dot forms denied instead of asked, terms in search replacements without a
prompt) → **53.3 %** (help/version and gitleaks; both are rare in the log, so
the jump is small). Remaining prompts: "not classifiable" 354 (`python -c` 21,
`%TEMP%` scripts, `[IO.File]::Create`, user-defined functions), secret
suspicion 75, "writing" 53, path not determinable 34, outside the project 12,
protected path 7, target/working folder unclear 4. Denied are 64 unique `&`/dot
forms of the log. The most frequent `ask` starts remain scripts beginning with
`$ErrorActionPreference = …` (50) or executing further, unclassifiable
statements after `cd` (30).

Two limitations so the number is not over-interpreted:

- The counting unit is the **unique call** (once per command + working folder)
  so that `git status` does not dominate the statistics. With `--all` the
  replay counts every execution frequency-weighted — nearly identical in this
  log window (1227 calls, 51.0 % → 49.9 %, because there are only ~34
  repetitions in the window). In session windows with few, often repeated
  commands the two views can diverge; both can be measured with the same
  script.
- All shell calls are counted, including those that already passed the static
  rules without a prompt. The share is therefore the share of calls that
  **demonstrably need no prompt** — not the number of prompts saved since the
  first version of the guard.
- The "evaluated permission=bash pattern=…" lines are unsuitable as a source:
  `pattern` is only the fragment a static rule matched (e.g. `ConvertFrom-Json`),
  not the command.

## Changeability

- Allowed commands: `READ_CMDLETS`, `READ_BINARIES`, `READ_GIT` in `src/guard.js`
- script blocks (always `ask`): `PIPELINE_BLOCK_CMDLETS`, `hasScriptBlock()`
- reading .NET types and methods: `TYPE_READ`, `SAFE_METHODS` — every addition
  needs a test case evidenced from the log (`src/analyze.mjs`)
- redirection search/string masking: `maskStrings()`, `hasRedirection()`
- network reads: `NET_CMD_NAMES`, `NET_BLOCK_FLAGS`, `NET_SAFE_METHODS`
- python allowance: `classifyPython()`
- node allowance: `NODE_SELF_SCRIPTS`, `classifyNode()`, `expandLeadVar()`
- denial of unreadable forms: `&`/dot branch in `classifyStatement()` plus
  aggregation in the block branch
- secret term exception: `SECRET_TERMS`, `REPLACE_OPERAND_RX`,
  `DOTNET_REPLACE_CALL_RX`, `maskReplaceOperands()`
- secrets: `SECRET_PATHS`
- file writing (path-checked): `FILE_WRITE_CMDLETS`, `FILE_WRITE_METHODS`
- hard writing (always `ask`): `WRITE_VERBS`
- hard blocks: `DENY_PATHS`, `DENY_COMMANDS`
- trusted folders: `guardOptions()` in `src/index.js`

After every change, run `node tests/test.mjs` and adjust the expectation in the test —
the test is the specification.

## Static layer: the `permissions`

The first layer lives outside this repository, in
`~/.config/opencode/opencode.jsonc`. It decides before the guard is asked:
`allow` runs without the hook ever seeing it, `deny` blocks reliably, and only
`ask` reaches `permission.evaluate`. The last matching rule wins. `policies` can
only deny (`allow`/`deny`), so prompts belong in `permissions`.

An excerpt showing which rules interact with the guard is in
`docs/opencode.permissions.example.jsonc`: trusted project and temp folders
allowed, secret and configuration paths blocked, everything else `ask`. The
excerpt is a template, not the live configuration of this machine.

**Where the Codex side is anchored.** Codex has no prefix list. Its boundary is
made of three parts under `~/.codex/`: `config.toml` with `approval_policy` and
`sandbox_mode` (plus `[sandbox_workspace_write]`), `rules/*.rules` as command
policy, and the PreToolUse hook `hooks/codex_guard.py`. The hook can only deny or
let through; the sandbox covers the rest. What `permissions` does here is done
there by sandbox boundaries, approval policy and hook together.

## What is allowed (short form)

**Read-only:** A script is allowed when **every** statement can be classified as
reading — for example `Get-*`, `Test-Path`, `Select-Object`, `Select-String`,
`ConvertFrom-Json`, `git status|diff|log|show`, `rg`, `grep`, `cat`, `cd`,
assignments, `[System.IO.File]::ReadAllText`, `npm view`, and help or version
calls with exactly one help word. Control blocks (`if`, `foreach`, `try`) count
only when their body reads as well.

**Script blocks are code of their own.** A block behind `ForEach-Object`,
`Where-Object`, `Select-Object` and relatives is judged as its own script; `ask`
and `deny` are passed through with their reason. Before that,
`Get-ChildItem | ForEach-Object { Remove-Item -Recurse -Force C:\Windows\x }`
counted as "read-only".

**Script files are code of their own.** For `pwsh -File`/`-Fi` the guard reads
the `.ps1`/`.psm1` file (up to 256 KiB, valid UTF-8, no NUL bytes) and judges
its content with the same rules as a visible command. Relative paths resolve
against the working folder of the call, never against the script's folder;
`$PSScriptRoot` stays unresolvable, and `-WorkingDirectory` stays `ask`. Nested
script calls are followed up to three levels; a cycle or a deeper chain stays
`ask`. `.cmd`, `.bat`, `.sh` and `.py` have a different syntax and stay `ask`.

**Writing inside the project:** allowed when every target is resolvable and lies
inside a trusted folder — `Set-Content`, `Add-Content`, `Out-File`, `New-Item`,
`Copy-Item`, `Move-Item`, `Rename-Item`, redirection into a file,
`[System.IO.File]::WriteAllText`, `git add` and `git commit` (without `--amend`).

**File tools follow the same protection paths.** When the static rule for `edit`,
`write` or `patch` yields `ask`, `scopeEdit()` checks all target paths; existing
path parts are resolved physically so that junctions and symlinks cannot hide
their target.

**Deleting is not writing** (user decision 29.10.2026): `Remove-Item`, `rm`,
`del` and relatives lead to a prompt as soon as `-Recurse` or `-Force` is set, a
target contains a wildcard, or it carries no known file extension. The project
folder's own `.git` stays hard-blocked.

The complete lists, all exceptions and their reasoning are above under "Rule set in detail".

## What is not allowed (table)

| Case                                                                          | Decision                                        |
| ----------------------------------------------------------------------------- | ----------------------------------------------- |
| writing outside the project folder                                            | `deny` (decision 25.10.2026)                    |
| write target not determinable (`$var`, foreign environment variable)          | `deny` (decision 10.11.2026)                    |
| write target with a wildcard                                                  | `ask`                                           |
| `Remove-Item` without a target (`Get-ChildItem \| Remove-Item`)               | `deny` (decision 10.11.2026)                    |
| writing into `<project>\.git`, `~/.config/opencode`, `~/.claude`, `~/.codex`  | `deny` (decision 25.10.2026)                    |
| writing into `<project>\.githooks`, `<project>\.github`, `opencode.jsonc`     | `ask` (decision 18.11.2026)                     |
| recursive deletion on the working folder itself                               | `deny` (decision 25.10.2026)                    |
| `git push`                                                                    | `ask` (static and guard)                        |
| `git branch -D`, `git checkout .`, `git restore .`                            | `deny` (guard; `branch -D` additionally static) |
| `git reset --hard`, `git clean`                                               | `deny` (static rule and guard)                  |
| `git branch -d`                                                               | `ask`; on Windows also `deny`                   |
| ↳                                                                             | (case-insensitive `-D` rule)                    |
| `git commit --amend`                                                          | `ask`                                           |
| `git commit --no-verify`, `git commit -n`                                     | `deny` (decision 15.11.2026)                    |
| `npm install`, `pip install`, `winget`, `npx`, `Start-Process`                | `ask`                                           |
| `Invoke-WebRequest`/`-RestMethod` with a save, send or credential plan        | `ask` (details in the methodology)              |
| `git config <key> <value>`                                                    | `ask`                                           |
| registry, task scheduler, `Set-ExecutionPolicy`, `Set-Acl`                    | `ask`                                           |
| `python` outside the allowance, `node` outside the self scripts,              | `ask`                                           |
| `pwsh -File` on `.cmd`, `.bat`, `.sh`, `.py`, or with an unreadable script    | `ask`                                           |
| `pwsh -File` with a cycle, deeper than three scripts, or over 256 KiB         | `ask`                                           |
| `& <command>`, dot-sourcing (target in variables)                             | `deny` (decision 3)                             |
| `Invoke-Expression`, `iex`, `-EncodedCommand`, `powershell -e`                | `deny` (decision 25.10.2026)                    |
| secret paths: `.env`, `.ssh`, `auth.json`, `*.pem`, `*.key`, `.npmrc`, `.aws` | `ask`                                           |
| secret terms: `password`, `secret`, `token`, `api_key`                        | `ask`                                           |
| `$env:NAME` with an unknown name (`$env:TEMP` is allowed)                     | `ask`                                           |
| writing to `.ssh`, `.gnupg`, `.aws/credentials`, `.git-credentials`           | `deny`                                          |
| `Format-Volume`, `Clear-Disk`, `Initialize-Disk`, `diskpart`                  | `deny`                                          |

Anything the classifier does not know stays at `ask` (fail closed).
Since 25.10.2026 a local decider precedes that `ask` (level 1).

## Two implementations: OpenCode and Codex

The same protection exists twice, with separate code. A change to one
implementation does not affect the other.

| Property    | OpenCode                                                           | Codex                                                      |
| ----------- | ------------------------------------------------------------------ | ---------------------------------------------------------- |
| Entry point | `src/index.js`: `Plugin.define` with `permission.hook("evaluate")` | `PreToolUse` hook from `~/.codex/hooks.json`, 10 s timeout |
| Check code  | `src/guard.js` (about 100 KB)                                      | `codex_guard.py` here in the repo (about 270 lines)        |
| Verdicts    | `allow`, `ask`, `deny`                                             | `deny` or pass through                                     |
| Basis       | shell decomposition, static lists, path check, MCP in three layers | text patterns on the command text, fixed catalogue         |
| Model       | yes, level 1/3 for unclear cases via `llama-server`                | no                                                         |
| Runtime     | inside the OpenCode process, synchronous                           | own process per call, synchronous                          |
| Failure     | exception is logged; static rules decide                           | hook does not start: Codex reports and lets it run         |
| Tests       | `node tests/test.mjs` (992 cases)                                   | `python -m pytest tests -q` (149 passed, 1 skipped)        |

**Why separate.** Codex has no `ask`; a hook can only deny or let through. The
Codex part is a narrow catalogue of hard cases; the sandbox covers the rest.
OpenCode can ask and therefore judge more finely. The differing treatment of
`git push` (OpenCode `ask`, Codex `forbidden`) is documented in ADR 0004 of the
parent project (`docs/adr/0004-codex-push-verbieten-opencode-fragt.md`).

**Checked together.** `tests/shared-cases.jsonl` holds 40 commands with the verdict
expected on each side; `node tests/test.mjs` and the Pytest run read the same file.
Both deny `reset --hard`, `checkout .`, `restore .`, `clean -f` and
`--no-verify` (including the short form `git commit -n`). For `git push`, `filter-branch`, `filter-repo`, recursive
deletion and `robocopy /MIR`, Codex denies while OpenCode asks. Since
17.11.2026 Codex also denies `echo ok & git push` and `rm -rf staging/../src`;
OpenCode asks there.

**Deletion roots in the Codex guard.** Recursive deletion is only allowed under
`cache/`, `staging/`, `tmp/` and `temp/` in the project folder and in the actual
system temp. The resolved path decides: `staging/../src`, `./temp/../.git`,
absolute targets outside and relative targets in a chain or shell wrapper are
denied (review 17.11.2026). The project anchor is the execution folder from the
hook input, otherwise the folder of the hook process.

**For maintenance.** A new rule must be maintained in both implementations. For
the 40 cases in `tests/shared-cases.jsonl` the test breaks as soon as one side
diverges; everything else remains a silent gap. Both sides now live in the same
repository, so each suite checks its half of the file without skipping.

## Publishing it as its own repository

This directory is cut so that it works as the root of its own repository
(`git init` here, not in the monorepo):

| File                   | Purpose                                                          |
| ---------------------- | ---------------------------------------------------------------- |
| `LICENSE`              | MIT                                                              |
| `package.json`         | `"type": "module"`, `npm test`, Node ≥ 20                        |
| `.gitignore`           | excludes `shell-reviewer.config.json`, logs, `node_modules`      |
| `src/`                 | plugin modules and reporting tools (JavaScript)                  |
| `tests/`                | Node tests, measurement tools and their case lists               |
| `scripts/`             | operation: deploy, reviewer, watchdog, ship, benchmarks          |
| `scripts/deploy.sh`    | POSIX counterpart to `deploy.ps1`                                |
| `scripts/deploy.ps1`   | Windows, with test run and SHA256 comparison, two targets        |
| `codex_guard.py`       | Codex hook (`PreToolUse`), pure text checking                    |
| `tests/`               | Pytest suite for the Codex guard                                 |
| `pyproject.toml`       | Ruff and Pyright configuration for the Python part               |
| `requirements-dev.txt` | pins for pytest, Ruff and Pyright                                |
| `README.md`            | entry point, English                                             |
| `README_de.md`         | entry point, German version                                      |
| `METHODOLOGY.md`       | this file, English                                               |
| `METHODOLOGY_de.md`    | German version                                                   |

Both programs live here: the OpenCode plugin (Node) and the Codex guard
(Python). The tests run separately because the runtimes are separate:

```powershell
node tests/test.mjs                     # OpenCode side, 992 cases
python -m pytest tests -q         # Codex side, 149 passed, 1 skipped
python -m ruff check .            # lint of the Python part
python -m pyright                 # type check of the Python part
```

The Python part needs its development dependencies once:
`python -m pip install -r requirements-dev.txt`.

`ci.yml` checks both on Windows and Linux (Node tests, Ruff, Pyright, Pytest)
and fails when a file contains a user path (`C:\Users\<name>`,
`/Users/<name>`) or a key pattern of common providers (OpenAI, OpenCode,
GitHub, AWS).

`guard.yml` is the reusable **CI test workflow** (tests, package contents,
path and key scan). It does not check runtime calls; runtime protection is the
plugin made of `src/index.js`, `src/guard.js` and `src/reviewer.js`.

These do not belong in the repository: `shell-reviewer.config.json`
(machine-dependent), logs and measurement artefacts. Credentials are
referenced exclusively through the variable name given in `apiKeyEnv`, never as
a value.

A note on classification:
The **reviewer** is generally usable.
The **guard** is a deliberately opinionated PowerShell policy with decisions
from one concrete workflow — valuable as a reference implementation, not as a
universal tool.
