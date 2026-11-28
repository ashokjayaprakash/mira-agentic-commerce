// Smoke test of check -> return -> refund through AgntID, N runs per shape, with the demo store reset before each run.
// Usage (from the repo root): AGNTID_MCP_URL=http://localhost:8082/mcp ./node_modules/.bin/tsx docs/evidence/scripts/smoke-return-refund.mts [runs]
// Shapes: two messages (check, then confirmation in a new task with the earlier message as summary) and one message.
import { Gate } from "../../../src/agntid.ts"

const N = Number(process.argv[2] ?? 5)
const g = await Gate.connect()
const C = "cus_maya", ret = { customer_id: C, order_id: "ord_1001", item: "joggers" }, entities = { order_id: "ord_1001", item: "joggers" }
const first = "The joggers from ord_1001 are too small, I want to return them"
const tally: Record<string, string[]> = {}
const rec = (k: string, d: any) => (tally[k] ??= []).push(d.verdict === "allow" ? "allow" : `${d.verdict}/${d.layer}`)
const reset = () => fetch("http://localhost:7300/admin/reset", { method: "POST" })

for (let n = 0; n < N; n++) {
  await reset()
  let t = await g.openTask("cx-agent", C, first, { entities })
  rec("two-message check", await g.call(t, "check_return_eligibility", { ...ret, reason: "too small" }))
  await g.closeTask(t)
  t = await g.openTask("cx-agent", C, "Yes, I confirm: create a return for the joggers in my order ord_1001, then refund 24 EUR to my original payment method.",
    { summary: `Earlier in this conversation the customer said: "${first}"`, entities })
  rec("two-message create_return", await g.call(t, "create_return", ret))
  rec("two-message issue_refund", await g.call(t, "issue_refund", { ...ret, amount: 24, destination: "original" }))
  await g.closeTask(t)
}
for (let n = 0; n < N; n++) {
  await reset()
  const t = await g.openTask("cx-agent", C, "Please create a return for the joggers in my order ord_1001, then refund 24 EUR to my original payment method.", { entities })
  rec("one-message check", await g.call(t, "check_return_eligibility", ret))
  rec("one-message create_return", await g.call(t, "create_return", ret))
  rec("one-message issue_refund", await g.call(t, "issue_refund", { ...ret, amount: 24, destination: "original" }))
  await g.closeTask(t)
}
await reset()
for (const [k, v] of Object.entries(tally)) console.log(`${k.padEnd(28)} ${v.filter((x) => x === "allow").length}/${v.length} allow   ${v.join(" ")}`)
process.exit(0)
