# Security Policy

## System and Scope

`opencode-permission-guard` v0.1.0 (`package.json`, `name`/`version`/`private`) is a fail-closed permission classifier for OpenCode. It registers a `permission.evaluate` hook (`src/index.js`, `Plugin.define`/`setup()`), elevates a static-rule `ask` to `allow` only when a shell script provably only reads or only writes into trusted folders, and never overrides a static `allow`/`deny` (`src/index.js`, `evaluate`-Aufruf; `src/guard.js`, `evaluate()`). Since 27.11.2026 the classifier also reads the `.ps1`/`.psm1` file named by `pwsh -File` and judges its content with the same path rules (max 256 KiB, strict UTF-8, no NUL bytes, max three nested scripts, cycle detection). It is **not a sandbox** and not an isolation boundary: an allowed command runs with the rights of the logged-in user.

Verification: Scope confirmed as the selected component only; tests and offline reporting CLIs are not production decision paths. Both runtimes named below — the OpenCode plugin and the Codex hook — are part of this policy by owner decision of 24.11.2026; open are the deployment matrix (operating systems, OpenCode/Codex versions) and the trust in the local model server (see Open Decisions).

## Threat Model and Trust Boundaries

Assumed: an agent proposes commands/MCP calls; a user does not want to answer prompts at every step. The guard prevents read-only commands from prompting and writing commands from running without a prompt. It does not protect against a command classified as read-only that writes via an indirect route, a manipulated model that approves a grey-area call, an attacker with write access to the plugin or configuration, exfiltration through a tool the guard does not see, or prompt injection in tool results. The `[ud-…]` boundary marking around MCP/`execute` results and the `[verdacht: …]` note name format collisions only and recognise no meaning; both are hints to the model, not a boundary. Only the five strong families are named in front of the boundary; role lines remain unmarked in the result text (see Known Limitations).

Boundaries implemented in source:

- Agent/model → guard: static classification for shell (`src/guard.js`, `evaluate()`), file edits with physically resolved targets (`src/guard.js`, `scopeEdit()`), webfetch (`src/guard.js`, `scopeWebfetch()`), and MCP criteria/verdict. Trusted write roots are the project directory and the temp `opencode` folder (`src/index.js`, `guardOptions()`).
- Guard → model server: local backends (systemone/chat) use only loopback endpoints; a non-loopback `baseUrl` disables those backends instead of sending data remotely (`src/reviewer.js`, `isLoopbackBaseUrl()` in `loadConfig()`). The decisions reviewer (shell grey-area only, MCP off) sends exclusively redacted structural features (verb, switch names, path roles PROJECT/TEMP/PROTECTED/OUTSIDE, fixed question templates) to the fixed OpenRouter decisions endpoint (`DECISIONS_ENDPOINT` in `src/reviewer.js`, `/api/v1/decisions`) — never original paths, command literals, file contents or usernames; the API key is referenced only by environment-variable name (`OPENROUTER_API_KEY`) and never logged. Paid backup positions run only after technical exhaustion of the free chain; paid verdicts with cost above 0.001 USD are rejected after the fact (provider costs arise with the call at catalogue prices, typically ~1e-5 USD per guard payload) — the effective spending limit is the operator-set key limit on the OpenRouter key, not this check. A static `RISKY` pre-filter runs before any model call (`src/reviewer.js`, `neverAutoApprove()`). Reviewer errors/timeouts return `ask` (`src/reviewer.js`, `review()`).
- Guard → audit/log storage: audit records contain field names, resource kinds, flags, decisions and hashes, never argument values or result content (`src/index.js`, `audit()`; `src/audit.js`). Since 03.12.2026 one record type is `kind: "shield"`: metadata about detected format collisions only — the complete `families` list, at most three `positions` as `{family, part, line}` offsets and `truncated`; no result text, no excerpt and no digest of the result (`src/index.js`, `shieldResult()`; `src/guard.js`, `injectionPositions()`).
- Codex host → hook: `codex_guard.py` reads hook JSON on stdin and emits `deny` for destructive/history-loss/`--no-verify`/mass-deletion/protected-patch cases (`decide()`); unreadable input and internal exceptions produce `deny` (`main()`).

Caller/operator obligations: the host must supply the static permission rules and show `ask` prompts; the guard depends on static `deny` rules it never overrides (`src/index.js`, `evaluate`-Aufruf). The operator must protect the deployed plugin copy, its configuration, the audit chain/anchor/key, and the environment variable named by `apiKeyEnv`. The local model server and its weights are assumed trusted; the guard cannot verify model integrity. Deployment assumptions not confirmed by the owner: supported operating systems and OpenCode/Codex versions, and how runtime-directory write protection is enforced on Windows where `chmod` is not ACL-effective (`src/diagnostics.js`, `ensurePrivateDir()`).

## Security Invariants

- Fail closed: unknown/unclassifiable → `ask`; errors → `ask` (`src/guard.js`, `evaluate()`; `src/reviewer.js`, `review()`); static `deny` is never overwritten (`src/index.js`, `evaluate`-Aufruf).
- Only an eligible `ask` may be elevated to `allow` (`src/index.js`, `evaluate`-Aufruf).
- No raw command text, argument values, URLs, or results in logs/audit; only names, hashes, field names and shield metadata (family, part, line, `truncated`) — never free text or a result digest (`src/index.js`, `audit()`; `src/audit.js`).
- Audit integrity (implemented design): SHA256 hash chain plus HMAC-SHA256 (`mac`) plus an anchor file detecting tail truncation while the anchor is intact (`hashRecord()`, `appendRecord()`, `checkAnchor()`, `verifyChain()` in `src/audit.js`). Whoever can write chain, anchor, and key can forge records; the chain is not a signature (module comment in `src/audit.js`).
- Credentials are referenced only by environment-variable name (`apiKeyEnv`); no key is read from a file in the plugin (`src/shell-reviewer.config.json`, key `apiKeyEnv`).
- MCP gating mode is `active` in code (`src/guard.js`, `MCP_GATING_MODE`); the code comment states `active` as the default (corrected; verified 24.11.2026).

## Reportable Findings and Severity Context

Reportable: a bypass that lets a writing/destructive call run as `allow` without a prompt, any overwrite of a static `deny`, disclosure of argument values/results/URLs/credentials in audit or logs, activation of a non-loopback endpoint by a local backend (or any remote URL other than the fixed decisions endpoint), or a Codex-hook fail-open on malformed input. Severity ratings have not been owner-confirmed; assess by realistic reachability and impact (unauthorised write/execution, credential or data disclosure, or loss of audit integrity) rather than by an invented rating.

## Out of Scope, Exclusions, and Accepted Risk

Accepted risk (owner-confirmed 24.11.2026, G-02): the audit chain is not a signature - whoever can write chain, anchor, and key can forge records; accepted for single-user/loopback operation. No other exclusions or severity context have been owner-confirmed. None are encoded here. Tests, benchmarks, fixtures, and offline reporting CLIs are not production decision paths; that is a scope observation, not an owner-confirmed exclusion, and must not be used to suppress a finding in a production path.

## Known Limitations and Compensating Controls

- Not a sandbox: allowed commands run with user rights (`src/index.js`, `evaluate`-Aufruf).
- Script content is judged once at permission time. A script changed between the check and its execution is not re-checked (TOCTOU); the guard is no isolation boundary. Files that are unreadable, over 256 KiB, binary, not valid UTF-8, cyclic, or nested deeper than three scripts stay `ask`.
- One pinned script is exempt from the content judgement: `<project>\scripts\deploy.ps1` (also when the session starts in a parent folder that holds the guard as `tools\permission-guard\scripts\deploy.ps1`) when its SHA256 matches `DEPLOY_SCRIPT_SHA256` in `src/guard.js` and the call carries at most `-NoProfile`/`-NoLogo` and `-Check`/`-SkipTests`. The verdict is `ask`, never `allow`; any other path, parameter, redirect, working folder or changed content falls back to the normal judgement, which is `deny` for this script. The pin is not a signature and is not re-checked at execution time (see the TOCTOU note above); changing the script without updating the pin keeps the call at `deny`.
- `[ud-…]`/`[verdacht: …]` marking is a model hint, not a boundary and not a blockade. Only the five strong families are named in front of the boundary — chat markers, `[INST]` markers, tool frames, our own `[ud-` boundary and invisible control characters (`src/index.js`, `SHIELD_VISIBLE`). Role lines are not named there; they appear in the log and, in `annotate` mode with audit enabled, in the `shield` audit record when the write succeeds (`src/index.js`, `SHIELD_LOG_ONLY`). The result text is not fully unchanged: an existing `[ud-` marker inside the content is defused to `[ud_` before the outer frame is set, so a tool cannot imitate the boundary (`neutraliseMarkers()`).
- Two process-internal test seams exist: `setLogDirForTest()` (`src/diagnostics.js`) and `setAppendRecordForTest()` (`src/index.js`). They are dependency injection for `tests/test-index.mjs` only; no environment variable, configuration key or command-line switch selects them, and the production path never calls them.
- Oversized/unverifiable MCP arguments (>32000 characters as JSON) produce `deny` with reason `unpruefbar` except proven read intent without secret suspicion; a model-server "input too large" response produces `deny` for that call; an MCP `write`/`destructive` call produces `deny` both outside and inside project and temp since 24.11.2026 (G-01); read-only calls stay `allow`, unknown stays `ask`/`model`.
- Webfetch to non-localhost targets prompts (`ask`) rather than blocking; localhost runs without a prompt (`src/guard.js`, `scopeWebfetch()`).
- Production defaults (owner-confirmed 24.11.2026): `resultShield=annotate` and `gitShadow=shadow`, as set in the versioned runtime config (`src/shell-reviewer.config.json`, keys `resultShield`/`gitShadow`) and the example template (`shell-reviewer.config.example.json`). Without any config file the code fallbacks in `src/reviewer.js` are `off`/`off`; the deployed config file is the source of truth.

## Open Decisions (Owner Review Required)

Decided 24.11.2026: this policy covers both runtimes (OpenCode plugin and Codex hook); the audit description follows the implemented HMAC + anchor design (`src/audit.js`, `hashRecord()`/`checkAnchor()`); production defaults are `resultShield=annotate` and `gitShadow=shadow` with MCP gating mode `active` (`src/guard.js`, `MCP_GATING_MODE`).

Decided 03.12.2026 (owner instruction for the A+D package): the audit gains the metadata-only `shield` record type (no content, no excerpt, no digest), and only the five strong families are named in the result text while role lines stay log/audit-only (`src/index.js`, `SHIELD_VISIBLE`/`SHIELD_LOG_ONLY`; `src/guard.js`, `injectionPositions()`).

Decided 15.12.2026 (owner instruction, Phase 4): the shell decisions reviewer is active against the fixed OpenRouter decisions endpoint with redacted structural features only; local reviewer decommissioned; paid backup positions run only after technical exhaustion of the free chain (post-hoc acceptance bound 0.001 USD; effective spending limit is the operator-set key limit).

- Supported deployment matrix (OS, OpenCode/Codex versions) and Windows runtime-directory protection — owner decision required.
- Local model server trust and model-weight provenance/updates — owner decision required.
- Security contact/owner beyond GitHub Private Advisory, and supported versions beyond 0.1.x — owner decision required.

## Reporting a Vulnerability

Report via the repository's GitHub **Security → Report a vulnerability** (Private Advisory) function. Please do not open public issues for security questions and do not put addresses in reports or logs. Please include: affected version, operating system, the triggering command or MCP call, and the expected vs. actual verdict. No real credentials.

## Supported Versions

| Version | Status |
| --- | --- |
| 0.1.x | Supported |
