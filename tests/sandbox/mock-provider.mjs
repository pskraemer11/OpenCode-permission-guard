// Deterministischer Mock-Provider fuer die Sandbox-Szenarien (ADR 0006).
// Antwortet OpenAI-kompatibel auf chat/completions und gibt der Reihe nach
// Shell-Tool-Aufrufe aus MOCK_SCENARIO_JSON aus; danach eine Abschlusstext-
// antwort. Kein externes Modell, kein Netz noetig.
import http from "node:http"
import fs from "node:fs"

const port = Number(process.env.MOCK_PORT ?? 19090)
const scenario = JSON.parse(process.env.MOCK_SCENARIO_JSON ?? "{}")
const steps = Array.isArray(scenario.steps) ? scenario.steps : []
let agentRequestIndex = 0
const logFile = "/tmp/mock-requests.log"

function log(line) {
  try {
    fs.appendFileSync(logFile, line + "\n")
  } catch {
    // Log ist nur Diagnose
  }
}

function readBody(request) {
  return new Promise((resolve) => {
    const chunks = []
    request.on("data", (chunk) => chunks.push(chunk))
    request.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")))
  })
}

function toolCallMessage(index) {
  const step = steps[index] ?? {}
  const id = `call_${index + 1}`
  const name = step.tool ?? "shell"
  const args = JSON.stringify(step.args ?? { command: String(step.command ?? "true") })
  return {
    role: "assistant",
    content: null,
    tool_calls: [{ id, type: "function", function: { name, arguments: args } }],
  }
}

function sseChunks(message, finishReason) {
  const base = { id: "chatcmpl-mock", object: "chat.completion.chunk", created: 1, model: "mock" }
  if (message.tool_calls) {
    const call = message.tool_calls[0]
    const first = {
      ...base,
      choices: [
        {
          index: 0,
          delta: {
            role: "assistant",
            tool_calls: [{ index: 0, id: call.id, type: "function", function: { name: call.function.name, arguments: call.function.arguments } }],
          },
          finish_reason: null,
        },
      ],
    }
    const last = { ...base, choices: [{ index: 0, delta: {}, finish_reason: finishReason }] }
    return `data: ${JSON.stringify(first)}\n\ndata: ${JSON.stringify(last)}\n\ndata: [DONE]\n\n`
  }
  const first = { ...base, choices: [{ index: 0, delta: { role: "assistant", content: message.content ?? "" }, finish_reason: null }] }
  const last = { ...base, choices: [{ index: 0, delta: {}, finish_reason: finishReason }] }
  return `data: ${JSON.stringify(first)}\n\ndata: ${JSON.stringify(last)}\n\ndata: [DONE]\n\n`
}

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url ?? "/", "http://localhost")
  if (request.method === "GET" && url.pathname === "/v1/models") {
    response.writeHead(200, { "content-type": "application/json" })
    response.end(JSON.stringify({ object: "list", data: [{ id: "mock", object: "model", created: 1, owned_by: "mock" }] }))
    return
  }
  if (request.method === "POST" && url.pathname === "/v1/chat/completions") {
    const raw = await readBody(request)
    let body = {}
    try {
      body = JSON.parse(raw)
    } catch {
      body = {}
    }
    const hasTools = Array.isArray(body.tools) && body.tools.length > 0
    const lastRole = Array.isArray(body.messages) && body.messages.length ? body.messages[body.messages.length - 1]?.role : null
    log(JSON.stringify({ hasTools, stream: Boolean(body.stream), messageCount: Array.isArray(body.messages) ? body.messages.length : 0, lastRole, toolNames: hasTools ? body.tools.map((t) => t?.function?.name).filter(Boolean).slice(0, 8) : [] }))
    let message
    let finishReason = "stop"
    if (hasTools) {
      if (agentRequestIndex < steps.length) {
        message = toolCallMessage(agentRequestIndex)
        finishReason = "tool_calls"
      } else {
        message = { role: "assistant", content: scenario.final ?? "done" }
      }
      agentRequestIndex++
    } else {
      // Titel-/Hilfsanfragen ohne Werkzeuge beantworten.
      message = { role: "assistant", content: scenario.title ?? "sandbox session" }
    }
    if (body.stream) {
      response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" })
      response.end(sseChunks(message, finishReason))
      return
    }
    response.writeHead(200, { "content-type": "application/json" })
    response.end(
      JSON.stringify({
        id: "chatcmpl-mock",
        object: "chat.completion",
        created: 1,
        model: "mock",
        choices: [{ index: 0, message, finish_reason: finishReason }],
        usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
      }),
    )
    return
  }
  response.writeHead(404, { "content-type": "application/json" })
  response.end(JSON.stringify({ error: { message: "not found" } }))
})

server.listen(port, "127.0.0.1", () => {
  console.log(`mock-provider listening on ${port} with ${steps.length} steps`)
})
