// Minimal TypeScript stand-in for the agntid-python SDK. It is plain MCP:
// agntid_task_open -> tool shortlist -> tool calls carrying agntid_task_id -> agntid_task_close.
// With AGNTID_MCP_URL empty it talks straight to the tools server (DIRECT mode, nothing enforced).
import { randomUUID } from "node:crypto"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js"
import { z } from "zod"
import { config } from "./config.js"
import { TOOLS } from "./tools-server.js"

export type Verdict = "allow" | "deny" | "review" | "error"
export type Decision = {
  verdict: Verdict
  layer: "agntid" | "backend" | "none"
  reason?: string
  // Full upstream error text; `reason` is truncated to 300 chars by the runtime client.
  detail?: string
  payload: any
  steps?: Array<{ step: string; status: string; reason?: string }>
  ms?: number
}

// Latency samples (PRD 5.5): task open and per tool call, in ms.
export const timings = { open: [] as number[], call: [] as number[] }
export const percentile = (xs: number[], p: number) => {
  if (!xs.length) return 0
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]
}
export type Task = { taskId: string; ok: boolean; reason?: string; shortlist: string[] | null }
export type TaskContext = { summary?: string; entities?: Record<string, unknown>; threadId?: string }
export type ToolInfo = { name: string; description?: string; inputSchema: any }

const parseJson = (text: string) => {
  try {
    return JSON.parse(text.slice(Math.max(0, text.indexOf("{"))))
  } catch {
    return null
  }
}
const textOf = (r: any) => (r?.content ?? []).map((c: any) => c.text ?? "").join("\n")
const unwrap = (body: any) => {
  if (!body || typeof body !== "object") return body
  let inner = body.__agntid_result ?? body.result ?? body
  if (typeof inner === "string") inner = parseJson(inner) ?? inner
  if (inner && typeof inner === "object") for (const k of Object.keys(inner)) if (k.startsWith("__agntid_")) delete inner[k]
  return inner
}

// Reads a proxied tool result. Shapes follow the agntid-python SDK's own tests: denials and reviews carry
// __agntid_policy_decision / __agntid_error, sometimes inside "Error calling tool: {...}" or a non-JSON wrapper.
export function parseDecision(r: any): Decision {
  const text = textOf(r)
  const body = r?.structuredContent ?? parseJson(text)
  const flow = body?.__agntid_execution_flow
  const steps = (flow?.steps ?? []).map((s: any) => ({
    step: String(s.step),
    status: String(s.status),
    reason: s.details?.verdict_reason ?? s.details?.reason ?? s.details?.error,
  }))
  const policy = body?.__agntid_policy_decision
  const intent = policy?.intent_validation
  const agError: string | undefined = body?.__agntid_error ?? /__agntid_error['"]?\s*:\s*['"]([^'"]+)/.exec(text)?.[1]
  const ranTool = steps.some((s: any) => s.step === "tool_execution")
  const payload = unwrap(body) ?? text
  const backendError = typeof payload?.error === "string" && typeof payload?.message === "string"
  // Review first: a held call also says allowed=false.
  const review =
    /review|hitl/i.test(String(intent?.verdict ?? intent?.status ?? "")) ||
    steps.some((s: any) => /hitl|review/i.test(s.status)) ||
    /review required|waiting for .*review/i.test(agError ?? "")
  if (review && !ranTool)
    return { verdict: "review", layer: "agntid", reason: intent?.verdict_code ?? policy?.reason ?? agError ?? "held for human review", payload: null, steps }
  const blocked = steps.find((s: any) => s.step !== "tool_execution" && /fail|denied|block|reject/i.test(s.status))
  const refused = /not authori[sz]ed|request denied|cannot be attributed|policy denied/i.test(text)
  if (!ranTool && !backendError && (blocked || refused || policy?.allowed === false || agError)) {
    const code = /\[([A-Z_]+);/.exec(agError ?? "")?.[1] ?? intent?.verdict_code
    const reason = intent?.verdict_reason ?? policy?.reason ?? blocked?.reason ?? agError ?? text.slice(0, 300)
    return { verdict: "deny", layer: "agntid", reason: code && !String(reason).includes(code) ? `${reason} [${code}]` : reason, payload: null, steps }
  }
  if (r?.isError) return { verdict: "error", layer: "backend", reason: payload?.message ?? text.slice(0, 300), detail: text, payload, steps }
  return { verdict: "allow", layer: "none", payload, steps }
}

export class Gate {
  private names = new Map<string, string>()
  private constructor(
    private client: Client,
    public enforced: boolean,
    public tools: ToolInfo[],
  ) {}

  static async connect(enforced = Boolean(config.agntidUrl)): Promise<Gate> {
    const client = new Client({ name: "agntid-post-purchase", version: "0.0.1" })
    await client.connect(new StreamableHTTPClientTransport(new URL(enforced ? config.agntidUrl || "http://localhost:8082/mcp" : config.toolsUrl)))
    const listed = (await client.listTools()).tools.filter((t) => !t.name.startsWith("agntid_"))
    const gate = new Gate(client, enforced, [])
    // The runtime may prefix tool names with its server id; we address tools by their base name.
    const base = ["lookup_order", "track_shipment", "check_return_eligibility", "create_return", "issue_refund", "check_appeasement_eligibility",
      "issue_goodwill_credit", "check_exchange_options", "create_exchange", "send_email", "handoff_to_care"]
    for (const b of base) {
      const real = listed.find((t) => t.name === b) ?? listed.find((t) => t.name.endsWith(b))
      if (real) {
        gate.names.set(b, real.name)
        gate.tools.push({ name: b, description: real.description, inputSchema: real.inputSchema })
      } else {
        // Not listed (the proxy may list tools only inside a task): fall back to our own definition.
        const own = TOOLS.find((t) => t.name === b)!
        gate.tools.push({ name: b, description: own.description, inputSchema: z.toJSONSchema(z.object(own.shape)) })
      }
    }
    if (enforced && listed.length < base.length) console.log(`agntid → proxy listed ${listed.length} tools; using local definitions for the rest`)
    return gate
  }

  private toBase = (real: string) => [...this.names.entries()].find(([, r]) => r === real)?.[0] ?? real

  // True only when the connected endpoint (proxy or local server) actually lists the tool. gate.tools always
  // carries local fallback definitions, so it cannot answer this.
  exposes(tool: string): boolean {
    return this.names.has(tool)
  }

  // context: trusted app state for AgntID (SDK ExecutionContext v1, agntid-python src/agntid/context.py). The prompt
  // stays the customer's own message; earlier turns and known entities go here, never into the prompt.
  async openTask(agentId: string, userId: string, prompt: string, context: TaskContext = {}): Promise<Task> {
    const taskId = randomUUID()
    if (!this.enforced) return { taskId, ok: true, shortlist: null }
    const started = Date.now()
    const execution_context = {
      version: "1.0",
      framework: { name: "mira-ts", adapter_version: "0.1.0", capabilities: ["conversation_summary"] },
      thread_id: context.threadId ?? "",
      turn_id: taskId,
      root_task_id: taskId,
      root_agent_id: agentId,
      conversation: {
        summary: (context.summary ?? "").slice(0, 8 * 1024),
        active_constraints: [],
        revoked_intent_ids: [],
        entity_references: { customer_id: userId, ...context.entities },
      },
      execution_plan: null,
      extensions: {},
    }
    const r = await this.client.callTool({
      name: "agntid_task_open",
      arguments: { task_id: taskId, agent_id: agentId, user_id: userId, prompt, execution_context },
    })
    timings.open.push(Date.now() - started)
    const body = unwrap(r.structuredContent ?? parseJson(textOf(r))) ?? {}
    const intent = body.intent ?? {}
    const names: string[] = intent.snapshot?.relevant_tool_names ?? intent.snapshot?.relevant_tool_ids ?? []
    const shortlist = intent.prepared === true ? names.map(this.toBase) : config.intentRequired ? [] : null
    return { taskId, ok: body.ok === true, reason: body.reason ?? intent.reason, shortlist }
  }

  async openDelegation(taskId: string, parent: string, acting: string, intent: string, allowlist: string[]): Promise<string | null> {
    if (!this.enforced) return null
    const delegationId = `${taskId}-care`
    const r = await this.client.callTool({
      name: "agntid_delegation_open",
      arguments: {
        task_id: taskId,
        delegation_id: delegationId,
        parent_agent_id: parent,
        acting_agent_id: acting,
        delegated_intent: { text: intent },
        tool_allowlist: allowlist.map((t) => this.names.get(t) ?? t),
      },
    })
    const body = unwrap(r.structuredContent ?? parseJson(textOf(r))) ?? {}
    return body.ok === false ? null : delegationId
  }

  async call(task: Task, tool: string, args: Record<string, unknown>, delegationId?: string | null): Promise<Decision> {
    const extra = this.enforced ? { agntid_task_id: task.taskId, ...(delegationId ? { agntid_delegation_id: delegationId } : {}) } : {}
    const started = Date.now()
    let d: Decision
    try {
      const r = await this.client.callTool({ name: this.names.get(tool) ?? tool, arguments: { ...args, ...extra } })
      d = parseDecision(r)
    } catch (error) {
      // Denials can also arrive as a JSON-RPC error whose message carries the AgntID envelope.
      const message = String((error as Error).message ?? error)
      d = parseDecision({ content: [{ type: "text", text: message }], isError: true })
      if (d.verdict === "error" && this.enforced && d.layer === "backend" && !d.payload?.error) d = { ...d, verdict: "deny", layer: "agntid" }
    }
    d.ms = Date.now() - started
    timings.call.push(d.ms)
    return d
  }

  async closeTask(task: Task) {
    if (this.enforced) await this.client.callTool({ name: "agntid_task_close", arguments: { task_id: task.taskId } }).catch(() => {})
  }
}
