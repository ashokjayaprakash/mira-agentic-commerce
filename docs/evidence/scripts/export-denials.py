"""Export every AgntID intent denial and withheld tool result from the runtime log to CSV.

Usage (from the repo root; the runtime compose folder is ../agntid-runtime):
  (cd ../agntid-runtime && docker compose logs --since 3h achr-runtime) > /tmp/runtime.log
  python3 -I docs/evidence/scripts/export-denials.py /tmp/runtime.log docs/agntid-denials.csv

Reads three runtime log lines and joins them by correlation id:
  "Intent validation flow started for tool <tool> (... correlation_id=<id>)"
  "Intent engine decision: failed (... confidence=<x>, correlation_id=<id>)"
  "Tool execution failed for <tool>: Tool result withheld ..."  (output shield; joined to the latest started id)
"""
import csv
import re
import sys

started: dict[str, str] = {}
order: list[tuple[str, str]] = []
rows: list[list[str]] = []
seen: set[tuple[str, str]] = set()

for line in open(sys.argv[1], errors="replace"):
    t = (re.search(r"\| (\d\d:\d\d:\d\d)", line) or [None, ""])[1]
    m = re.search(r"Intent validation flow started for tool (\S+) .*correlation_id=(corr-\d+)", line)
    if m:
        started[m[2]] = m[1]
        order.append((m[1], m[2]))
        continue
    m = re.search(r"Intent engine decision: failed .*confidence=([\d.]+), correlation_id=(corr-\d+)", line)
    if m and ("intent", m[2]) not in seen:
        seen.add(("intent", m[2]))
        rows.append([t, started.get(m[2], "?"), "intent_deny", m[1], m[2]])
        continue
    m = re.search(r"Tool execution failed for (\S+): Tool result withheld", line)
    if m:
        corr = next((c for tool, c in reversed(order) if tool == m[1]), "?")
        if ("withheld", corr) not in seen:
            seen.add(("withheld", corr))
            rows.append([t, m[1], "output_withheld", "", corr])

rows = [r for r in rows if r[1].startswith("mira.")]
with open(sys.argv[2], "w", newline="") as f:
    w = csv.writer(f)
    w.writerow(["time_utc", "tool", "stage", "intent_confidence", "correlation_id"])
    w.writerows(rows)
print(f"{len(rows)} rows -> {sys.argv[2]}")
