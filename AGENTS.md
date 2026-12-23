# AGENTS.md — permission-guard

Working rules for agents in this repository.

## Checks

```powershell
node tests/test.mjs              # full suite, exit code 1 on any mismatch
node tests/test-wiring.mjs       # fake git: deny prevents execution
node tests/bench-mcp.mjs         # 54 fixed cases, 31 of them denials
python -m pytest tests -q        # Codex guard, including tests/shared-cases.jsonl
python -m ruff check .           # Python lint
python -m pyright                # Python type check
```

All six must be green before committing. For the Python part, install
`python -m pip install -r requirements-dev.txt` once. Changes to
`src/reviewer.js` additionally need `node tests/bench-model.mjs --repeat 3`
against a running model.

## Deploy

Only through `deploy.ps1` (Windows) or `deploy.sh`. The script runs `test.mjs`,
`bench-mcp.mjs` and the Python tests, copies and compares SHA256. There are two
targets: `~/.config/opencode/plugins/permission-guard` (OpenCode plugin) and
`~/.codex/hooks` (Codex guard). Both runtime copies are write-protected;
individual files are never written there.

`src/guard.js` pins the content of `scripts/deploy.ps1` (`DEPLOY_SCRIPT_SHA256`);
only that content is asked for instead of being denied. Every change to
`deploy.ps1` must bring the new hash in the same change set, otherwise the call
stays `deny`. The first deploy afterwards runs by hand, because the running guard
still holds the old hash.

## Rules

- **Fail closed:** anything unknown stays `ask`; a `deny` is never overridden.
- **The source is the truth:** comments explain the why and change with the code.

## History

`CHANGELOG.md` says *what* changed, file by file; it is append-only.
`PLANUNG.md` and `MEMORIES.md` — the *why*, with state and next step,
append-only — are maintained locally and are not part of this repository.

## Tests — tmp_path workaround (Codex Windows sandbox)

**Background.** Pytest creates `tmp_path` and base temp directories with
`mode=0o700`; the Codex sandbox can no longer access them afterwards.
That is a sandbox bug, not a project bug — reported at
<https://github.com/openai/codex/issues/19791> (as an additional comment there),
still open. This section only documents the workaround until it goes away.
Comparison and rationale: `CHANGELOG.md` in the neighbouring repository
`../AI+IDE-Hints/tools/pareto-llm-picker`, ADR `docs/adr/0003-tmp-path-workaround-codex-sandbox.md`.

The fixture in `tests/conftest.py` therefore overrides `tmp_path`:

1. A permanently existing repository folder serves as artefact root:
   `tests/artifacts/` (created in `tests/conftest.py`).
2. `tests/artifacts/` is listed in `.gitignore`.
3. One folder per test under `tests/artifacts/`, created with `.mkdir()`
   (without `mode`).
4. Clean up after the test with `shutil.rmtree(..., ignore_errors=True)`.
5. Do not use the `--basetemp` flag.

Avoid (bypasses the fixture and falls back to `0o700`):

- `tmp_path_factory.mktemp`
- `tempfile.TemporaryDirectory` / `tempfile.mkdtemp`

New tests take the `tmp_path` parameter; the fixture applies automatically. If
the workaround disappears, the tests run unchanged on Pytest's built-in
`tmp_path` again.
