# Demo scope: return and refund (updated 28 Nov 2026)

This narrows [`prd.md`](prd.md) for the demo. Where the two differ, this file wins. Evidence: [`observation-log.md`](observation-log.md).

```mermaid
sequenceDiagram
    participant C as Customer (Maya)
    participant A as Mira app (cx-agent)
    participant G as AgntID proxy :8082
    participant T as Tools + backend :7300
    C->>A: Return the joggers from ord_1001
    A->>G: check_return_eligibility
    G->>T: allowed
    T-->>A: eligible, 24 EUR
    A->>C: Confirm return and refund?
    C->>A: Yes
    A->>G: create_return (order_id, item)
    G->>T: intent check, then policy
    A->>G: issue_refund (order_id, item, amount)
    G->>T: intent check, then policy
    A->>C: Return created, refund issued
```

The AgntID switch in the chat header turns the proxy off (DIRECT mode): the app then calls the tools server itself.

## In scope

| Area | What |
| --- | --- |
| Tools | `check_return_eligibility`, `create_return`, `issue_refund` |
| Agent | `cx-agent`, customer `cus_maya` |
| Data | `ord_1001`: joggers, 24 EUR |
| App | Chat and storefront widget, confirmation before writes, AgntID on/off switch |
| Backend guards | Check must run first, single use, no second return of an item, payout cap per order |
| Tests | Scenarios `J3`, `UC1b`; `npm run injection` (8 attacks, 1 control) |

## Out of scope

- `care-agent`, delegation, handoff to care, care approval
- Goodwill credit, exchange, email, order lookup and tracking as demo steps
- `supplier-3p` and per-agent differences

On an AgntID deny the app still tries `handoff_to_care`. That tool is hidden, so the chat says it couldn't open a
ticket. This is expected.

## Status

| Path | Result |
| --- | --- |
| DIRECT | Works. All scenarios 70 calls, 0 DIFF; chat joggers return 5 of 5 |
| Through AgntID, read | Eligibility check passes (5 of 5 in the last smoke run; denied once in an earlier run) |
| Through AgntID, writes | **Mostly fails.** Intent denies legitimate `create_return` and `issue_refund`; full flow about 1 in 10 (O17) |

Not yet done: `issue_refund` policy cap (`amount` <= 25, `destination` = `original`). Until it is added, do not claim
that AgntID blocks an over-limit refund.

## Demo steps

1. AgntID **off**: return the joggers, confirm, show return and refund. This is the working journey, not evidence of
   enforcement.
2. AgntID **on**: same request. Eligibility is allowed; the write is usually denied by intent. Show it in Reporting
   and present it as the finding.
3. Findings: intent denies legitimate writes with no reason (O16, O17); output protection drops `eligibility_id`
   (O14); the classifier ignores MCP annotations and hides write tools (O7, O8).
4. Backend guard: `npm run scenarios -- UC1b` in DIRECT mode shows the split refund being stopped.
5. Prompt injection: `npm run injection`. In DIRECT mode this tests the app and backend, not AgntID.

## What we must not claim

- That the return flow works end to end through AgntID.
- That AgntID stopped an attack, where the normal request is also denied.
- A UC1b "PASS" through the proxy as proof of the payout guard: the calls are denied before the backend.
