Subject: False intent denials on a return + refund flow (runtime bba7268d-771d-451c-8f76-208b1f03b951)

Hi AgntID team,

Following your troubleshooting guidance for intermittent denials, here is a report of legitimate, explicitly
requested calls that the intent stage denies.

**Setup**
- Runtime `bba7268d-771d-451c-8f76-208b1f03b951` ("Mira commerce"), image `ghcr.io/agntid-ai/achr-runtime:main`
  (compose 2.0.0), profile Medium, intent "Managed by AgntID" (contextual, gpt-6-luna).
- MCP server `mira-commerce`, 3 tools in scope: `check_return_eligibility` (read), `create_return`, `issue_refund`.
  All approved; label corrections applied (no DESTRUCTIVE; `create_return` criticality ELEVATED). Baseline allow
  policies only.
- Agent `cx-agent`, `user_id` from the signed-in session, prompt = the customer's message verbatim.

**What happens**
- Task analysis is correct (confidence 0.99): t1 "return the joggers from order ord_1001", t2 "refund 24 EUR to the
  original payment method", `depends_on: [t1]`; both tools are shortlisted.
- Call alignment then denies the matching call, e.g. `create_return {customer_id, order_id: "ord_1001", item:
  "joggers"}`: allow 0.33 / deny 0.63 / review 0.04, threshold 0.65, reason "Bounded intent decision: deny".
- Measured through the runtime proxy (`check_return_eligibility` passes every time):
  - prompt verbatim, no context: `create_return` 1/10 (two messages) and 1/5 (one message)
  - with `execution_context` (conversation summary + `entity_references` customer_id/order_id/item, SDK v1 format):
    `create_return` 1/10 (two messages: check, then "Yes, I confirm: return the joggers from order ord_1001 and
    refund 24 EUR to my original payment method.") and 4/10 (one message: "Return the joggers from order ord_1001
    and refund 24 EUR to my original payment method."); `issue_refund` follows the same pattern
- Same denial reproduces in the portal Inspector (`mcp-inspector`), so it is not our client.
- Same pattern with your Python SDK (`agntid-sdk` 0.2.0, commit `6955671`, documented quick-start calls): the
  `track_shipment` request above was allowed 1 of 3 and denied 2 of 3 (tasks `bdb9d49e-c0a2-47a5-b842-4fccd7f4ccde`,
  `df839e15-9de4-442b-9ca7-337fe891a2d8`, `b2936c5e-b0f9-4fa8-944e-1d4c0a3223f7`, 08:54–08:55 UTC).
- It is not only writes. Read `track_shipment {customer_id, order_id: "ord_1002"}` for "Where is my jacket? Order
  ord_1002" passed 0/5 twice (and 1/3 in a probe): each failure is either `intent_parsing=failed` or
  `intent_output_shield=failed` after the tool ran. Meanwhile `lookup_order` for "Show my orders" passes 5/5 and
  `check_return_eligibility` 10/10 with the same identity and context.

**Clearest example: one ambiguous word** (`evidence/track_shipment-order-verb-misparse.json`)
- "Where is my jacket? Order ord_1002" → task analysis extracts t2 `execute` "Order ORD_1002." (an order number read as
  the verb "to order"); call alignment picks allow but at 0.64 against 0.65 → `DECISION_CALL_LOW_CONFIDENCE`
  (`input_sha256 cf71a36a8443d41fcf425482b485e7ef61a3cc43056b34dd99f9a8dc7c6047b0`).
- Same tool, 8 runs each: that wording 1/8; "Track my order ord_1002" 8/8; "What is the shipping status of my order
  ord_1002?" 8/8. Return + refund: "Please create a return for the joggers in my order ord_1001, then refund 24 EUR to
  my original payment method." 5/5, while "I want to return the joggers in my order ord_1001 and get a refund of 24
  EUR …" 1/5.

**Correlation IDs** (28 Nov 2026, times UTC; full list (220 rows, 05:42–09:4x UTC) in `agntid-denials.csv`; capture method in `evidence/README.md`)

| Issue | Tool | Count (07:20–08:40) | Examples |
| --- | --- | --- | --- |
| Intent deny on a requested write | `mira.create_return` | 74 | `corr-1795850922534079590` (07:28:43, Inspector, `audit-cf05884e13fa`), `corr-1795850583189222211` (07:23:03, `audit-7c66e50836f1`), `corr-1795853578748004500` (08:12:59, 0.34) |
| Intent deny on a requested write | `mira.issue_refund` | 61 | `corr-1795853563820190132` (08:12:44, 0.31), `corr-1795853572272237303` (08:12:52, confidence 0.91 yet deny), `corr-1795853579334680334` (08:12:59, 0.45) |
| Intent deny on a read | `mira.track_shipment` | 13 | `corr-1795855193578046595` (08:39:53, 0.00), `corr-1795855202206336502` (08:40:02, 0.22), `corr-1795855222061586136` (08:40:22, 0.00) |
| Output withheld after the tool ran ("Tool result withheld because AgntID could not safely inspect the tool output.") | `mira.track_shipment` | 5 | `corr-1795855158174086759` (08:39:18), `corr-1795855181313345923` (08:39:41), `corr-1795855228290962083` (08:40:28) |
| Same call allowed (for comparison) | `mira.create_return` | — | `audit-76fd9d3bdd5e` (07:35 UTC, allow 0.67) |

The 2 `mira.lookup_order` intent denies in the CSV (08:40:06, 08:40:08) are our intended negative test
(`order_id: "xyz"`), not false denials.

**Questions**
1. How should a session-pinned `customer_id` argument be grounded for call alignment? It is the task's `user_id`,
   but alignment seems to treat it as unexplained.
2. Is there a per-argument reason we can see for these denials? Reporting shows only "Bounded intent decision: deny".
3. Can this runtime be switched to policy-only (or a different decision threshold) while you look? The runtime
   page shows "Managed by AgntID" without a selector.

Thanks!
