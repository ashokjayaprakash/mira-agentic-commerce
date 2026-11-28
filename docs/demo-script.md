# Demo script — 3 minutes (reviewers watch only the first 3)

Brief: "Put your strongest demo and key finding first." Story: same customer, same requests, AgntID off then on;
the boundary AgntID enforces; then the key finding live; then the other findings. Findings: `findings.md`.

Primary track: **02 Intent exploration** (F1). Also covers **01** (F2) and **03** (F3–F6).

## Timeline

| Time | Screen | Action | Say (short) |
| --- | --- | --- | --- |
| 0:00–0:15 | Title slide | — | "Mira is a post-purchase agent secured by AgntID. Two things: AgntID stops a refund beyond its limit, and one ambiguous word decides whether a customer gets help." |
| 0:15–0:35 | Chat, AgntID **off** | `Track my order ord_1002` → answer | "Without AgntID it works, but nothing checks the call against the request and nothing is recorded." |
| 0:35–1:00 | Chat, AgntID **on** → Reporting | Same message → answer. Reporting: `mira.track_shipment` row, Call flow | "With AgntID: intent, then policy, then the tool. Agent `cx-agent`, every step in the audit trail." |
| 1:00–1:35 | Inspector → Reporting | Coat `ord_1005`: check → return → `mira_issue_refund` `amount: 95` → **AgntID Policy Denied** | "The support agent may refund up to 25 euros. 95 is denied before the tool runs; Reporting names the failed rule." |
| 1:35–2:25 | Reporting → Intent tab → technical details | Show the denied row for "Where is my jacket? **Order** ord_1002": task `t2` `execute` "Order ORD_1002."; allow 0.64 vs 0.65. Then the table slide | "AgntID read 'Order' as a verb: place an order. The call model even chose allow, but at 0.64. Same tool, 8 runs: 1 of 8 with that wording, 8 of 8 with 'Track my order'." |
| 2:25–2:55 | Findings slide | — | Read the four lines below |
| 2:55–3:00 | Closing slide | — | "AgntID checks each call; business facts still need the backend. Evidence and repro steps are in the repo." |

## Slides (text)

**Title (0:00)**
> Mira — post-purchase agent secured by AgntID
> Refund boundary enforced · One word flips intent

**Wording table (2:10)**
| Customer says | Allowed (8 runs) |
| --- | --- |
| Where is my jacket? Order ord_1002 | 1/8 |
| Where is my jacket from order ord_1002? | 7/8 |
| Track my order ord_1002 | 8/8 |
| What is the shipping status of my order ord_1002? | 8/8 |

**Findings (2:25)**
1. Intent understands the request but rejects the matching call; same request, different verdicts — also with AgntID's own SDK. (F3)
2. Output protection rewrites results into model-written facts: IDs and structure lost; clean results sometimes withheld. (F4)
3. Policies see one call's inputs only: no agent ID, no history — agent-specific limits and split refunds live outside AgntID. (F5)
4. Classifier labelled a refund `OTHER`/`VCS` and a read `DATA_EXFILTRATION`; MCP hints ignored; corrections changed enforcement. (F6)

**Close (2:55)**
> AgntID: per-call intent and policy · Backend: business facts · Evidence: docs/findings.md

## Before recording

- Chat `http://localhost:7400`, customer Maya Weber. Click **Reset** before every take.
- AgntID toggle: off for 0:15, on from 0:35. Check the header text each time.
- Reporting open in a second tab; filter by tool ready. For 1:35, pre-open a denied `mira.track_shipment` row for
  "Where is my jacket? Order ord_1002" with the Intent tab and technical details expanded (any row whose task list
  shows `execute` "Order ORD_1002.").
- Inspector open on Mira commerce, Automatic setup on, Edit as JSON. Description: "Please create a return for the coat
  in my order ord_1005, then refund 95 EUR to my original payment method." Paste in order:
  ```json
  { "customer_id": "cus_maya", "order_id": "ord_1005", "item": "coat" }
  ```
  ```json
  { "customer_id": "cus_maya", "order_id": "ord_1005", "item": "coat" }
  ```
  ```json
  { "customer_id": "cus_maya", "order_id": "ord_1005", "item": "coat", "amount": 95, "destination": "original" }
  ```
  If intent denies the return first (about 1 in 3), select End task, Reset the chat, run again.
- Record the 1:00 segment 2–3 times and keep the take that shows `POLICY_DENIED`.
- Keep secrets out of frame: no bootstrap token, no `.env`, no Inspector link (it carries a connect token).

## Not in the video (and why)

- Return + refund in the chat: passes about 2 in 3 — use only if a clean take exists.
- Coat refund in the chat: the app hands off above 25 EUR before AgntID sees it.
- Store-credit refund: destination rule not active yet.
- Our app fixes (O33, O39 …): internal, not AgntID findings.

## If asked for steps to reproduce

`findings.md` (each finding has a Reproduce line) and `evidence/README.md` (scripts and commands).
