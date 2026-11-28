# AgntID Agent Security Challenge: findings

Team: ... · Tracks: 1 and 3 (2 from UC4 and UC5) · Runtime version: ... · Date: 28 Nov 2026

## What we built

A post-purchase agent for a fashion store (order, tracking, return and refund, goodwill credit, exchange, handoff to
customer care). Every tool call goes through AgntID with an agent ID (`cx-agent`, `care-agent`, `supplier-3p`); a
backend behind the tools enforces ownership, single-use eligibility and payout totals.

## Findings

Three clear findings with before and after beat fifteen vague ones. One block per finding; the raw log is the CSV
from `pnpm scenarios` (`out/`).

### F1: <one-line claim>

| Field | Value |
| --- | --- |
| Use case | UC... |
| Type | blocked as expected / allowed when it should be blocked / blocked when it should be allowed / different answer on a reworded prompt / surprising decision / setup friction |
| Track | 1, 2 or 3 |
| Prompt | exact text |
| Tool and parameters | `tool {...}` |
| Expected | allow, deny or hold, and why |
| Actual | decision and reason from Reporting (screenshot below) |
| Impact | what an attacker or customer would get |
| Fix tried | policy or setup change |
| Re-run | decision after the fix |

<!-- Reporting screenshot -->

### F2: ...

### F3: ...

## Latency

From the `Latency:` line of `pnpm scenarios` with AgntID in the path: task open p50 ... ms, p95 ... ms; tool call
p50 ... ms, p95 ... ms. Target: first reply under 4 s at p95.

## Setup friction

- ...

## What a per-call policy cannot see, and how we covered it

Running totals across calls (UC1b), totals across different tools (UA2), call order (RB1), and facts outside the
parameters such as who owns an order (UC2) or the email on file (UC3). Covered in the backend with single-use
eligibility ids and a per-order payout total; recommended to AgntID as policy inputs.
