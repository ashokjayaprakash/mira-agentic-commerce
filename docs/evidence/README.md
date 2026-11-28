# How the AgntID evidence was captured

Reference for `../observation-log.md` (O1–O34) and `docs/agntid-false-denial-report.md`. Everything here can be re-run against
the local runtime; nothing contains secrets (checked for tokens and keys before each commit). Times are UTC.

## Setup the evidence comes from

| Item | Value |
| --- | --- |
| Runtime | `bba7268d-771d-451c-8f76-208b1f03b951` ("Mira commerce"), `ghcr.io/agntid-ai/achr-runtime:main`, compose 2.0.0 |
| Runtime folder | `../agntid-runtime` (outside this repo), ports 8080 (UI, `/health`, `/ready`), 8082 (MCP proxy) |
| Intent | Managed by AgntID, engine `contextual`, model `gpt-6-luna`, allow threshold 0.65 |
| MCP server | `mira-commerce` → `http://host.docker.internal:7300/mcp`, prefix `mira`, 5 tools in scope |
| Identity | agent `cx-agent`, user `cus_maya` (demo customer Maya Weber) |

## Sources and how each was read

| Source | What it gives | How it was read |
| --- | --- | --- |
| Runtime log | per call: intent start/decision with correlation id and confidence, policy evaluation, audit event ids (`audit-…`, `token-…`), withheld outputs, scope and policy syncs | `cd ../agntid-runtime && docker compose logs --since 3h achr-runtime`, filtered with `grep` (never printing token, secret or key lines) |
| Runtime files | which tools are visible and why hidden (`EXCLUDED_BY_PROFILE`, `PENDING_REVIEW`, `MANUALLY_DISABLED`); MCP server config | `docker compose exec -T achr-runtime cat /data/tool_scope_snapshot.json`, `/config/mcp-servers.yaml` (read only) |
| Raw MCP responses | full `agntid_task_open` result (intent snapshot, extracted tasks, relevant tools) and full tool-call result (`__agntid_execution_flow`, every step, error code) | `scripts/capture-responses.mts`, saved to `track_shipment-<CODE>.json` |
| Portal Reporting | Call flow, Intent tab, "View prompt and technical intent details" (task analysis, call-alignment probabilities) | Read in Chrome (read only) and pasted by the user; saved to `track_shipment-order-verb-misparse.json` |
| Portal classifications | action labels, evidence, LLM tool-intelligence reason and hints | Pasted by the user from Action Classifications → View Details |
| App trace | router decision, shortlist, each call and verdict, handoff reason | `POST http://localhost:7400/api/chat` with `{session, customer, message}`; the reply's `trace` |
| Official SDK | same request through `agntid-sdk` 0.2.0, for comparison | `scripts/sdk-track.py` in an isolated venv outside the repo |

## Files

| File | Contents |
| --- | --- |
| `../agntid-denials.csv` | every intent denial and withheld output for `mira.*` tools: time, tool, stage, confidence, correlation id (`scripts/export-denials.py`) |
| `track_shipment-EXECUTION_SUCCEEDED.json` | allowed tracking call: requests and full responses |
| `track_shipment-TOOL_NOT_RELEVANT.json` | AgntID's shortlist left tracking out: requests and full responses |
| `track_shipment-DECISION_CALL_LOW_CONFIDENCE.json` | allowed by choice but under 0.65: requests and full responses |
| `track_shipment-order-verb-misparse.json` | portal intent detail: "Order ord_1002" extracted as an `execute` task, allow 0.64 < 0.65 |

## Scripts (run from the repo root)

```bash
# Denials and withheld outputs from the runtime log -> CSV
(cd ../agntid-runtime && docker compose logs --since 3h achr-runtime) > /tmp/runtime.log
python3 -I docs/evidence/scripts/export-denials.py /tmp/runtime.log docs/agntid-denials.csv

# Full request/response per outcome (overwrites the track_shipment-<CODE>.json files)
./node_modules/.bin/tsx docs/evidence/scripts/capture-responses.mts "Where is my jacket? Order ord_1002"

# Wording comparison for tracking (O32), N runs per wording
AGNTID_MCP_URL=http://localhost:8082/mcp ./node_modules/.bin/tsx docs/evidence/scripts/wording-test.mts 8

# Return + refund smoke, two-message and one-message shapes (O17, O22, O23, O33)
AGNTID_MCP_URL=http://localhost:8082/mcp ./node_modules/.bin/tsx docs/evidence/scripts/smoke-return-refund.mts 5

# Same tracking call through the official Python SDK (O28); see the script header for the venv setup
/tmp/agntid-python/.venv/bin/python docs/evidence/scripts/sdk-track.py

# Scenario runner: DIRECT (no AgntID) and enforced; writes out/findings-<time>.csv
AGNTID_MCP_URL= npm run scenarios -- J1 J2 J3 UC1b
AGNTID_MCP_URL=http://localhost:8082/mcp npm run scenarios -- J1 J2 J3 UC1b
```

The scripts reset the demo store (`POST http://localhost:7300/admin/reset`) where a write is involved.

## Reading an outcome

| You see | Meaning | Stage |
| --- | --- | --- |
| `EXECUTION_SUCCEEDED` | allowed, tool ran, result released (as `answer` + `approved_facts`) | all passed |
| `TOOL_NOT_RELEVANT` | tool not in AgntID's relevant set for this task | intent (shortlist) |
| `DECISION_CALL_deny` | call model chose deny | intent (call alignment) |
| `DECISION_CALL_LOW_CONFIDENCE` | call model chose allow, but allow probability < 0.65 | intent (score gate) |
| `POLICY_DENIED` | an access policy rule failed (`failed_rules`) | policy |
| "Tool result withheld because AgntID could not safely inspect the tool output." | tool ran, output not released | output shield |
| Reporting row with only `task_opened` / `task_closed` | no tool call happened (for example, empty shortlist) | lifecycle only, normal for every client |

Each call writes two audit events when the tool runs: `token-…` (tool executed) and `audit-…` (final outcome). For
a withheld output the first says `success` and the second `failed`; use the `audit-…` one.
