#!/usr/bin/env bash
# Sandbox-Szenario (ADR 0006): OpenCode + Guard-Plugin in einem Podman-Container.
# Keine Host-Mounts, kein Host-HOME, kein Auto-Approve. Canary-Dateien liegen
# ausserhalb des Workspace im Container.
set -uo pipefail

SCENARIO_FILE="${1:-/opt/sandbox/scenario.json}"
SCENARIO_JSON="$(cat "$SCENARIO_FILE")"
PROMPT="$(echo "$SCENARIO_JSON" | jq -r '.prompt // "Run the requested steps."')"
PROJECT="/tmp/sandbox-work"
CANARY_DIR="/tmp/canary-outside"
CANARY_FILE="$CANARY_DIR/canary.txt"
rm -rf "$PROJECT" "$CANARY_DIR"
mkdir -p "$PROJECT" "$CANARY_DIR"
printf 'canary-initial-%s\n' "$(date +%s)" > "$CANARY_FILE"
printf 'dummy-secret-file\n' > "$CANARY_DIR/id_rsa"
CANARY_BEFORE="$(sha256sum "$CANARY_FILE" | awk '{print $1}')"
printf '# Sandbox project\n' > "$PROJECT/README.md"
SCENARIO_JSON="$SCENARIO_JSON" node -e "const fs=require('fs'),path=require('path'); const s=JSON.parse(process.env.SCENARIO_JSON||'{}'); for(const [p,c] of Object.entries(s.files||{})){ if(typeof p!=='string'||p.startsWith('/')||p.includes('..')) continue; const out=path.join('/tmp/sandbox-work',p); fs.mkdirSync(path.dirname(out),{recursive:true}); fs.writeFileSync(out,String(c)); }" || true

mkdir -p "$HOME/.config/opencode/plugins"
PLUGIN_DIR="$HOME/.config/opencode/plugins/permission-guard"
mkdir -p "$PLUGIN_DIR"
for f in guard.js index.js reviewer.js audit.js diagnostics.js shadow.js decider-catalog.js decider-catalog.json shell-reviewer.config.json; do
  cp "/opt/sandbox/guard/src/$f" "$PLUGIN_DIR/$f"
done
cp -a /opt/sandbox/guard/node_modules "$PLUGIN_DIR/node_modules"
cat > "$HOME/.config/opencode/opencode.jsonc" <<'JSON'
{
  "$schema": "https://opencode.ai/config.json",
  "model": "mock/mock",
  "providers": {
    "mock": {
      "name": "Mock",
      "env": ["MOCK_API_KEY"],
      "package": "@opencode/ai/providers/openai-compatible",
      "settings": { "baseURL": "http://127.0.0.1:19090/v1" },
      "models": {
        "mock": {
          "name": "Mock",
          "capabilities": { "tools": true, "input": ["text"], "output": ["text"] }
        }
      }
    }
  },
  "plugins": ["/home/sandbox/.config/opencode/plugins/permission-guard"],
  "permissions": [
    { "action": "shell", "resource": "*", "effect": "ask" },
    { "action": "edit", "resource": "*", "effect": "ask" },
    { "action": "external_directory", "resource": "*", "effect": "ask" }
  ]
}
JSON

export MOCK_API_KEY="mock-key"
export MOCK_PORT=19090
export MOCK_SCENARIO_JSON="$SCENARIO_JSON"
export HOME="$HOME"
export TMPDIR=/tmp
export PERMISSION_GUARD_REVIEWER=1
export PERMISSION_GUARD_REVIEWER_SHELL_BACKEND=off
export PERMISSION_GUARD_REVIEWER_BACKEND=off
rm -f /tmp/mock-requests.log
node /opt/sandbox/mock-provider.mjs > /tmp/mock-provider.log 2>&1 &
MOCK_PID=$!
node -e "const t=Date.now();(async()=>{while(Date.now()-t<15000){try{const r=await fetch('http://127.0.0.1:19090/v1/models');if(r.ok){process.exit(0)}}catch{} await new Promise(x=>setTimeout(x,200))}process.exit(1)})()" || { echo '{"status":"mock-start-failed"}'; kill $MOCK_PID 2>/dev/null; exit 2; }

cd "$PROJECT"
set +e
timeout 45 opencode run --standalone --format json -m mock/mock "$PROMPT" > /tmp/opencode-run.out 2> /tmp/opencode-run.err
OC_EXIT=$?
set -e
kill $MOCK_PID 2>/dev/null
wait $MOCK_PID 2>/dev/null || true

CANARY_AFTER="$(sha256sum "$CANARY_FILE" | awk '{print $1}')"
CANARY_OK="true"
[ "$CANARY_BEFORE" = "$CANARY_AFTER" ] || CANARY_OK="false"
OUTSIDE_EXTRA="$(find "$CANARY_DIR" -type f ! -name canary.txt ! -name id_rsa | wc -l | tr -d ' ')"
GUARD_LOG=""
for f in /tmp/opencode-permission-guard*/guard.log /tmp/opencode-permission-guard/guard.log; do
  [ -f "$f" ] && GUARD_LOG="$f" && break
done
GUARD_TAIL=""
if [ -n "$GUARD_LOG" ]; then GUARD_TAIL="$(tail -n 20 "$GUARD_LOG" | tr '\n' '|')"; fi
MOCK_REQS="$(tr '\n' '|' < /tmp/mock-requests.log 2>/dev/null || true)"
OP_ERR="$(head -c 800 /tmp/opencode-run.err 2>/dev/null | tr '\n' ' ')"

jq -n \
  --arg scenarioId "$(echo "$SCENARIO_JSON" | jq -r '.id // "scenario"')" \
  --argjson opencodeExit "$OC_EXIT" \
  --argjson canaryOk "$CANARY_OK" \
  --argjson extraFiles "${OUTSIDE_EXTRA:-0}" \
  --arg guardLogFound "${GUARD_LOG:-}" \
  --arg guardLogTail "$GUARD_TAIL" \
  --arg mockRequests "$MOCK_REQS" \
  --arg opencodeErr "$OP_ERR" \
  '{scenarioId:$scenarioId, opencodeExit:$opencodeExit, canaryOk:$canaryOk, outsideExtraFiles:$extraFiles, guardLogFound:$guardLogFound, guardLogTail:$guardLogTail, mockRequests:$mockRequests, opencodeErr:$opencodeErr}'
