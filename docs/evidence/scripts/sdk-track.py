"""Same tracking call through AgntID's official Python SDK, to compare with our TypeScript client (O28).

Setup, outside the repo (third-party code, isolated venv):
  git clone --depth 1 https://github.com/AGNTID-AI/agntid-python.git /tmp/agntid-python
  python3 -m venv /tmp/agntid-python/.venv && /tmp/agntid-python/.venv/bin/python -m pip install -e /tmp/agntid-python
Run:
  /tmp/agntid-python/.venv/bin/python docs/evidence/scripts/sdk-track.py
Uses only the documented quick-start calls. Prints task ids so the runs can be found in Reporting.
"""
import asyncio
import json
import os

import agntid

URL = os.environ.get("AGNTID_MCP_URL", "http://localhost:8082/mcp")
AGENT, USER, PROMPT = "cx-agent", "cus_maya", "Where is my jacket? Order ord_1002"


async def once(n: int) -> None:
    async with agntid.AgntidMCPClient(URL) as client:
        task_id = agntid.create_task(AGENT, USER, PROMPT)
        wrapped = agntid.wrap_client(client, task_id)
        async with agntid.task_context(client, task_id):
            details = await agntid.send_task_open_details(client, task_id, AGENT, USER, PROMPT)
            result = await wrapped.call_tool_async("mira_track_shipment", {"customer_id": USER, "order_id": "ord_1002"})
            denial = agntid.get_last_denial(clear=True)
            print(f"run {n} task={task_id}")
            print(f"   task_open: {str(details)[:200]}")
            print(f"   result: {'DENIED ' + agntid.format_denial(denial)[:160] if denial else json.dumps(result, default=str)[:200]}")


async def main() -> None:
    for n in range(1, 4):
        await once(n)


asyncio.run(main())
