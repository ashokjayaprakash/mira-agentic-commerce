// Capture the exact task-open and tool-call requests with AgntID's full responses, one JSON file per outcome code.
// Usage (from the repo root): ./node_modules/.bin/tsx docs/evidence/scripts/capture-responses.mts ["<customer message>"]
// Writes docs/evidence/track_shipment-<CODE>.json (EXECUTION_SUCCEEDED, TOOL_NOT_RELEVANT, DECISION_CALL_*).
import { randomUUID } from "node:crypto"
import { mkdirSync, writeFileSync } from "node:fs"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js"

const URL_ = process.env.AGNTID_MCP_URL || "http://localhost:8082/mcp"
const prompt = process.argv[2] ?? "Where is my jacket? Order ord_1002"
const c = new Client({ name: "agntid-post-purchase", version: "0.1.0" })
await c.connect(new StreamableHTTPClientTransport(new URL(URL_)))
const text = (r: any) => (r?.content ?? []).map((x: any) => x.text ?? "").join("")
const json = (s: string) => { try { return JSON.parse(s.slice(s.indexOf("{"))) } catch { return null } }
const seen = new Set<string>()
mkdirSync("docs/evidence", { recursive: true })

for (let n = 1; n <= 8 && seen.size < 3; n++) {
  const task_id = randomUUID()
  const openArgs = {
    task_id, agent_id: "cx-agent", user_id: "cus_maya", prompt,
    execution_context: {
      version: "1.0", framework: { name: "mira-ts", adapter_version: "0.1.0", capabilities: ["conversation_summary"] },
      thread_id: "", turn_id: task_id, root_task_id: task_id, root_agent_id: "cx-agent",
      conversation: { summary: "", active_constraints: [], revoked_intent_ids: [], entity_references: { customer_id: "cus_maya", order_id: "ord_1002" } },
      execution_plan: null, extensions: {},
    },
  }
  const openRes = await c.callTool({ name: "agntid_task_open", arguments: openArgs })
  const callArgs = { customer_id: "cus_maya", order_id: "ord_1002", agntid_task_id: task_id }
  let callRes: any
  try { callRes = await c.callTool({ name: "mira_track_shipment", arguments: callArgs }) } catch (e) { callRes = { content: [{ text: String(e) }], isError: true } }
  await c.callTool({ name: "agntid_task_close", arguments: { task_id } })
  const parsed = json(text(callRes))
  const flow = parsed?.__agntid_execution_flow ?? parsed
  const code = flow?.error_code ?? (text(callRes).match(/TOOL_NOT_RELEVANT|DECISION_CALL_\w+|EXECUTION_SUCCEEDED/) ?? ["UNKNOWN"])[0]
  console.log(`run ${n}: ${code}  task=${task_id}  correlation=${flow?.correlation_id ?? "?"}`)
  if (seen.has(code)) continue
  seen.add(code)
  writeFileSync(`docs/evidence/track_shipment-${code}.json`, JSON.stringify({
    captured_at_utc: new Date().toISOString(), endpoint: URL_,
    request_task_open: { name: "agntid_task_open", arguments: openArgs }, response_task_open: json(text(openRes)),
    request_tool_call: { name: "mira_track_shipment", arguments: callArgs },
    response_tool_call: { isError: callRes.isError ?? false, parsed },
  }, null, 2))
}
process.exit(0)
