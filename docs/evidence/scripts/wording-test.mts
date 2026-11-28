// Measure how often AgntID allows the same tool call for different customer wordings (O32).
// Usage (from the repo root): AGNTID_MCP_URL=http://localhost:8082/mcp ./node_modules/.bin/tsx docs/evidence/scripts/wording-test.mts [runs]
// Prints, per wording: allowed n/N, how often tracking was in AgntID's relevant set, outcome codes, extracted task actions.
import { randomUUID } from "node:crypto"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js"

const N = Number(process.argv[2] ?? 8)
const prompts = [
  "Where is my jacket? Order ord_1002",
  "Where is my jacket from order ord_1002?",
  "Track my order ord_1002",
  "What is the shipping status of my order ord_1002?",
]
const c = new Client({ name: "agntid-post-purchase", version: "0.1.0" })
await c.connect(new StreamableHTTPClientTransport(new URL(process.env.AGNTID_MCP_URL || "http://localhost:8082/mcp")))
const text = (r: any) => (r?.content ?? []).map((x: any) => x.text ?? "").join("")

for (const prompt of prompts) {
  let allow = 0, relevant = 0
  const codes: Record<string, number> = {}, actions: Record<string, number> = {}
  for (let n = 0; n < N; n++) {
    const task_id = randomUUID()
    const open = await c.callTool({ name: "agntid_task_open", arguments: {
      task_id, agent_id: "cx-agent", user_id: "cus_maya", prompt,
      execution_context: { version: "1.0", framework: { name: "mira-ts", adapter_version: "0.1.0", capabilities: ["conversation_summary"] },
        thread_id: "", turn_id: task_id, root_task_id: task_id, root_agent_id: "cx-agent",
        conversation: { summary: "", active_constraints: [], revoked_intent_ids: [], entity_references: { customer_id: "cus_maya", order_id: "ord_1002" } },
        execution_plan: null, extensions: {} } } })
    let snap: any = {}
    try { snap = JSON.parse(text(open)).intent?.snapshot ?? {} } catch {}
    if ((snap.relevant_tool_names ?? []).includes("mira_track_shipment")) relevant++
    for (const t of snap.tasks ?? snap.task_analysis?.tasks ?? []) actions[t.action] = (actions[t.action] ?? 0) + 1
    let r: any
    try { r = await c.callTool({ name: "mira_track_shipment", arguments: { customer_id: "cus_maya", order_id: "ord_1002", agntid_task_id: task_id } }) } catch (e) { r = { content: [{ text: String(e) }], isError: true } }
    const code = r.isError ? (text(r).match(/TOOL_NOT_RELEVANT|DECISION_CALL_\w+|withheld|POLICY_DENIED/)?.[0] ?? "error") : "ALLOW"
    if (code === "ALLOW") allow++
    codes[code] = (codes[code] ?? 0) + 1
    await c.callTool({ name: "agntid_task_close", arguments: { task_id } })
  }
  console.log(`${JSON.stringify(prompt).padEnd(54)} allowed ${allow}/${N}  tracking-relevant ${relevant}/${N}  ${JSON.stringify(codes)}  actions ${JSON.stringify(actions)}`)
}
process.exit(0)
