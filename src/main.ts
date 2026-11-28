// Starts the tools server, connects to AgntID (or directly to the tools), then serves the chat and care console.
import { Gate } from "./agntid.js"
import { config } from "./config.js"
import { startToolsServer } from "./tools-server.js"
import { startWeb } from "./web.js"

startToolsServer()
const gate = await Gate.connect()
console.log(
  gate.enforced
    ? `agntid → ${config.agntidUrl} (enforced; ${gate.tools.length} tools visible through the proxy)`
    : "agntid → DIRECT mode: AGNTID_MCP_URL is empty, so NOTHING is enforced",
)
if (!config.llmConfigured) console.log("llm    → not configured: chat is off; the scenario runner still works")
startWeb(gate)
