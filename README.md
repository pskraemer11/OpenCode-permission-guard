# permission-guard

## Why this exists

The OpenCode harness, unlike ChatGPT/Codex, ships no sandbox that protects the
operating system and forbidden paths — and running it inside a VM or container
costs a lot of resources (and has other drawbacks). So I built a permission guard
for OpenCode that consists of three layers:

1. Extensive statically defined rules as a `permissions` block in
   `~/.config/opencode/opencode.jsonc`.
2. Checks that inspect running shell and MCP calls.
3. An LLM reviewer for the remaining `ask` cases — the dynamic layer (productive
   default: the OpenRouter `decisions` backend, then no local server is needed;
   alternatively local decision models such as pplx-decider-flash-v1.3 IQ4_XS (local default since 2026-12-17; Kev-4B via `-ModelPath`) via the `systemone` backend
   as a manual/legacy choice).

This scheme also protects against destructive commands inside your own working
area (`rm -r`), which a sandbox does not cover.

Static rules have one advantage here: they are mandatory and not a matter of the
model's judgement. The drawback: especially for shell rules they match only the
first word of a command. Real agent calls often start with `cd`, a variable or a
pipe — the rule does not apply, and the prompt is back. This guard reads the whole
command: it allows what provably only reads or only writes inside the project,
refuses what it cannot prove, and asks the reviewer for the grey zone (productive:
the OpenRouter decider chain).
No sandbox — but no blind approvals either.

## Workflow

A request passes through these layers:

```text
Agent: shell command or MCP call
        │
        ▼
1  Static rules  ~/.config/opencode/opencode.jsonc
        ├─ allow ─────────────────────────────────────────────▶ executes
        ├─ deny  ─────────────────────────────────────────────▶ refused
        └─ ask
             │
             ▼
2  Guard (this plugin, permission.evaluate)
        ├─ reads only / writes only into trusted folders ─────▶ allow
        ├─ writes outside the project or to protected
        │  paths, MCP write call without a provable
        │  in-project target, unresolvable target,
        │  call via & or . ───────────────────────────────────▶ deny
        ├─ detected send or write parameter,
        │  provable in-project target ────────────────────────▶ ask (no model)
        │  unresolvable variable ─────────────────────────────▶ ask (no model)
        └─ not classifiable
             │
             ▼
3  Reviewer (decisions remote; local model only for systemone/chat)
        ├─ "works only inside the project folder" ────────────▶ allow
        └─ no / timeout / error ──────────────────────────────▶ ask the user
```

## Problem and solution

Static rules match the **prefix** of a command. An agent almost always starts
with `cd`, a variable or a pipe, so the rule misses and a prompt appears although
nothing is being written.

The guard hooks into `permission.evaluate` and reads the **whole** command: it
raises `ask` to `allow` only when the script provably only reads or only writes
into trusted folders. Trusted are the session's project folder and
`%TEMP%\opencode`; an `allow` or `deny` from the static rules is never touched.

How the classification works in detail — command splitting, path resolution,
exceptions, the full lists and the short form of denials and prompts — is in
`METHODOLOGY.md` under "Rule set in detail".

Which static rules interact with the guard is shown in
`docs/opencode.permissions.example.jsonc` (an excerpt, not a live configuration).

## Installation

Source: this repository (the folder holding `src/`, `tests/` and `scripts/`).
Runtime: `$HOME\.config\opencode\plugins\permission-guard\` or
`${XDG_CONFIG_HOME:-$HOME/.config}/opencode/plugins/permission-guard` on Linux
and macOS. Since 15.11.2026 there is a second target, `$HOME\.codex\hooks\`, with
`codex_guard.py` (the Codex hook).

The runtime directory is deliberately write-protected (permission `ask`): no
agent should be able to change its own rules unnoticed. Development and testing
therefore happen in the project, and deployment happens **once**:

```powershell
cd "$HOME\Python-Projekte\permission-guard"
pwsh -File .\scripts\deploy.ps1          # tests + copy + hash comparison
pwsh -File .\scripts\deploy.ps1 -Check   # compare only
```

```sh
cd "$HOME/Python-Projekte/permission-guard"
./scripts/deploy.sh            # tests + copy + hash comparison
./scripts/deploy.sh --check    # compare only
```

Neither deploy script deploys when `node tests/test.mjs`,
`node tests/bench-mcp.mjs` or `python -m pytest tests -q` fails. Deploy
compares/reports byte differences between source and runtime for the listed
files; Windows (`deploy.ps1`) also copies and SHA256-compares the versioned
active configuration, while POSIX (`deploy.sh`) compares only its FILES and CODEX_FILES lists —
a preserved, differing target configuration is not reported (exception). The guard asks once for the
deploy call itself — `pwsh -File <project>\scripts\deploy.ps1` with at most
`-Check`/`-SkipTests` — when the script content matches the SHA256 pinned in
`src/guard.js` (`DEPLOY_SCRIPT_SHA256`); it never allows it. Every change to
`deploy.ps1` needs the new hash in the same change, and the first deploy after
that runs by hand, because the running guard still holds the old hash. Do not link the directory by junction or symlink: the guard
would then sit in a folder with write permission, and the self-protection
boundary would be gone.

After cloning, install the Node dependency from the lock file once; without it
the commit test gate fails:

```powershell
npm ci                  # @opencode/plugin from package-lock.json
npm run test:index
```

On Windows, `$HOME` in Git Bash and WSL points at the Linux home, not at the
Windows profile. There either use `deploy.ps1` or set the targets:
`PERMISSION_GUARD_TARGET` and `PERMISSION_GUARD_CODEX_TARGET` to the Windows
paths (`/mnt/c/Users/<name>/...` in WSL, `/c/Users/<name>/...` in Git Bash).

## Operation

For the local backends (`systemone`/`chat`) everything stays at `ask` without a
running loopback server; the productive `decisions` backend needs no local
server (see the update below). Endpoint, model, grammar and timeout are in
`shell-reviewer.config.json`. Windows (`scripts/deploy.ps1`): the versioned
`src/shell-reviewer.config.json` is copied to the runtime on every deploy —
version changes there and deploy. POSIX (`scripts/deploy.sh`): an existing
target configuration is preserved and never overwritten; the example template
is copied only when no target configuration exists yet. The example template
is a safe pattern (`systemone`, `decisions` disabled), not the live
configuration.

**Update 16.12.2026 — two modes.** The productive default is the `decisions`
backend (OpenRouter, fixed endpoint `/api/v1/decisions`). The chain comes from
the versioned catalog `src/decider-catalog.json`; `decisions.profile` selects a
profile (`shell-prod`): `perplexity/pplx-decider-v1.3:free` →
`perplexity/pplx-decider-flash-v1.3:free` → `perplexity/pplx-decider-v1.2` →
`liquid/d1.2` → `ask`. The code validates catalog and profile fail-closed
(provider `openrouter` only, exact versioned API slugs, no aliases, max. 4
positions, max. 2 free before max. 2 paid, active entries with `choice`+`noul`);
any catalog/profile error disables the remote path (`ask`). Model maintenance is
a catalog diff plus gates, benchmark and deploy; scores in the catalog are
snapshots only (see `docs/decision-benchmarks-vergleich-2026-12.md`). Only
redacted structure is sent (verb, switch names, path roles
PROJECT/TEMP/PROTECTED/OUTSIDE); MCP level 3 is off and no local server is
needed. The local backends `systemone`/`chat` (loopback-only, enforced) remain
as a manual/legacy choice — the table below describes that local mode, and the
`start-reviewer.ps1` example below is optional local operation, not the
production assumption:

| Field        | Meaning                                                                                              |
| ------------ | ---------------------------------------------------------------------------------------------------- |
| `enabled`    | reviewer on/off                                                                                      |
| `baseUrl`    | OpenAI-compatible endpoint (localhost only, enforced)                                                |
| `model`      | model name: `pplx-decider-flash-v1.3` for `systemone`; in the chat path for backends that require it |
| `apiKeyEnv`  | name of the environment variable with the key, never the key itself                                  |
| `timeoutMs`  | upper bound, then `ask`                                                                              |
| `grammar`    | GBNF; empty only for backends that reject it                                                         |
| `gitShadow`  | `off` or `shadow`; in shadow mode destructive Git forms with `effect=allow` are only logged          |
| `extraRisky` | project-specific patterns that are never allowed                                                     |

A non-localhost `baseUrl` (file or environment) disables the local backends
instead of being called; everything then stays at `ask`. This loopback rule
applies to the local backends only — the `decisions` backend uses its fixed
endpoint above. `ask` is a prompt, not a block: confirming it frees the action.

Overridable via environment: `PERMISSION_GUARD_REVIEWER` (`0`/`1`), `_URL`,
`_MODEL`, `_KEY_ENV`, `_TIMEOUT_MS`, `_BACKEND` (`mcpBackend`),
`_SHELL_BACKEND`, `_THRESHOLD` (`mcpThreshold`) and `_SHELL_THRESHOLD`
(`shellThreshold`), `PERMISSION_GUARD_GIT_SHADOW` (`0`/`1` or `off`/`shadow`),
`PERMISSION_GUARD_GIT_SHADOW_LOG` (path or `off`).

Both threshold variables only take effect inside the permitted band 0.5 up to
but excluding 1.0 (`THRESHOLD_BOUNDS` in `src/reviewer.js`); a value outside it
is discarded, and the file or the default applies instead.

**G3 shield (optional; code default off, enabled in the versioned configs).**
Both versioned configs carry a `g3` block (`enabled: true`, loopback
`baseUrl`, model `pplx-decider-flash-v1.3`, `threshold: 0.286`,
`timeoutMs: 2000`); without a config block the code default stays off, and
the activation takes effect in production only after the operator redeploys
the config by hand. Only with `resultShield: annotate` and G3 enabled does
each shielded text part go — cleaned, sequentially — to the local SystemOne
endpoint; a hit adds a `[g3-verdacht: …]` hint token before the `[ud-…]`
frame, and a miss does not mean clean (the token is a hint only; accepted
blind spot — see `SECURITY.md`). No probability appears in text, audit or
log. `PERMISSION_GUARD_G3_ENABLED=0` switches it off for one process,
`=1` switches a valid block on; any invalid or non-loopback block stays
off. The server must be running manually — G3 never starts it.

**Location.** The file is read from the directory next to `reviewer.js`: in the
deployed plugin that is the flat plugin directory, in the repository it is
`src/`. A `shell-reviewer.config.json` in the repo root has had no effect since
the move to `src/` (21.11.2026) — it is not found, and the defaults apply
silently. For measurements inside the repository the environment variables are
therefore the more reliable route: they work regardless of location.

```powershell
.\scripts\start-reviewer.ps1                       # llama-server, pplx-decider-flash-v1.3 IQ4_XS, port 8080
.\scripts\start-reviewer.ps1 -ModelPath "D:\…\other.gguf" -Port 8081
.\scripts\start-reviewer.ps1 -Cpu -Server "C:\…\llama-server.exe"   # without GPU offload
.\scripts\start-reviewer.ps1 -Batch 2048 -Ubatch 2048               # smaller batch
.\scripts\start-reviewer.ps1 -Stop
```

The script resolves the path to `llama-server.exe` in this order: `-Server`,
then `LLAMA_CPP_SERVER_EXE`, then the entry in `PATH`, and finally the built-in
default path. A variable that is set but does not exist is skipped. Both bench
scripts use the same order. To set it permanently for the user:

```powershell
[Environment]::SetEnvironmentVariable("LLAMA_CPP_SERVER_EXE", "C:\path\to\llama-server.exe", "User")
```

The default path uses CUDA with `-ngl all`. `-Cpu` is meant for machines without
an NVIDIA graphics card or for a pure CPU build; set `timeoutMs` to 8000 there,
because one decision then takes about 4 s. Why the starter passes
`-b 2048 -ub 2048` is explained in `METHODOLOGY.md` under "Operational details".

**Configuration is read once, at load time.** `loadConfig()` runs in `setup()`,
so once per plugin instance. A change to `shell-reviewer.config.json` therefore
does **not** take effect immediately:

- A plain restart of the app window is **not** enough. The desktop app connects
  to the already running `opencode-cli` server; that server holds the plugin
  instance and with it the old configuration.
- Reliable is a file touch on `src/index.js` or `src/reviewer.js`: the file
  watcher reloads the plugin, and a new `setup: base=…` line appears in the log.
- Alternatively stop all OpenCode processes (including `opencode-cli`) and start
  again.

You can verify this in the guard log: compare the timestamp of the last `setup:`
line against the modification time of the configuration file.

## Two implementations: OpenCode and Codex

The same protection exists twice, with separate code: the OpenCode plugin in
`src/` (Node) and the Codex hook `codex_guard.py` (Python). A change to one
implementation does not affect the other. Codex has no `ask`; its hook can only
deny or let through, so it covers a narrow catalogue of hard cases and leaves
the rest to the sandbox. Hook errors (unreadable input, internal failures)
deny instead of letting through; a hook that cannot start at all is the
host's decision. Both sides read the same 40 cases from
`tests/shared-cases.jsonl` so they cannot drift apart.

Details, the shared test cases and the differing deletion roots are in
`METHODOLOGY.md` under "Two implementations: OpenCode and Codex".

## Limits

- **No sandboxing.** An allowed command runs with your rights. The plugin only
  decides about place and kind of access — it isolates nothing.
- **Model-dependent polarity.** A new model can swap `Ja` and `Nein` (observed
  with `Jev-Style-Qwen3.5-2B`). The smoke test catches that because the allow
  cases fall back to `ask`.
- **A model verdict is no guarantee.** Hence the static list before it and `ask`
  as the default in every doubtful case.
- **Path checking is text analysis.** A command that computes its target path
  only at runtime and cannot be resolved safely (`Join-Path` with an unknown
  part, loop variable) becomes `deny`.
- **`python` and `node` run only inside the allowances**, otherwise `ask`.
  Interpreters execute arbitrary code. A script behind `pwsh -File` is allowed
  only after its content was read and judged; a file that cannot be read stays
  `ask`.
- **A `cd` into another drive** makes relative targets unclear → `deny`.
- **The decision model has a batch limit, not a character limit.** Over-long
  requests are answered by the server with an error that the guard turns into
  `deny` for that call.
- **The guard only sees what OpenCode asks about.** A `deny` rule in
  `opencode.jsonc` is dependable and is not bypassed — verified on 21.11.2026:
  after adding `{ "action": "edit", "resource": "~/.config/opencode/*",
  "effect": "deny" }`, the agent was refused write access to the very file it
  had changed shortly before. An `allow` rule, by contrast, leaves **no trace in
  the guard log**: the hook decides and logs only when the static rule yields
  `ask`. Saved approvals ("Allow always") turn `ask` into `allow` before the
  hook is consulted. If you want to watch what happens, you need rules that do
  not allow silently — `external_directory` set to `ask` is the switch for
  that.

## Checking it yourself

```powershell
node tests/test.mjs                  # 1304 unit tests, classifier and reviewer
node tests/test-wiring.mjs           # fake git: deny prevents execution
node tests/test-index.mjs            # plugin wiring, fake OpenCode
node tests/bench-mcp.mjs             # 54 fixed MCP cases, 31 of them denials
node tests/smoke-reviewer.mjs        # 9 cases against the running configuration
python -m pytest tests -q           # Codex guard
python -m ruff check .              # Python lint
python -m pyright                   # Python type check
```

The CI pins every action to a full commit SHA and sets
`persist-credentials: false`. In this repository and in the template,
`zizmor` and `dependency-review` are required checks in addition to the test
matrix; the ruleset requires a pull request with 0 approvals.

The Codex guard tests use a repo-local `tests/conftest.py` fixture instead of
Pytest's `tmp_path` (the Codex Windows sandbox cannot use Pytest's `0o700`
temp directories). Test artifacts land in the git-ignored `tests/artifacts/`.
The convention is recorded in `AGENTS.md` and `docs/adr/0003-tmp-path-workaround-codex-sandbox.md`.

`node src/replay.mjs` replays the commands from `opencode.log` against the
classifier and shows how many run without a prompt; `node src/analyze.mjs`
breaks the remaining prompts down by cause.

`%TEMP%\opencode-permission-guard[-<uid>]\guard.log` holds one line per decision.
Command texts are never stored raw, only as `<name>#<hash>`; directory and file
are private on POSIX (0700/0600).

## Further reading

| File                                      | Content                                                      |
| ----------------------------------------- | ------------------------------------------------------------ |
| `METHODOLOGY.md`                          | rule set in detail, decision model, MCP verdict, measurement |
| `METHODOLOGY_de.md`                       | the same in German                                           |
| `CHANGELOG.md`                            | file-by-file changes (German)                                |
| `docs/adr/0002-reviewer-und-sandbox.md`   | reviewer and sandbox compared (German)                       |
| `docs/opencode.permissions.example.jsonc` | excerpt of the static rules that interact with the guard     |
