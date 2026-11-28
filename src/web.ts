// Chat UI + care console API. One page (public/index.html), JSON endpoints under /api.
import { readFileSync } from "node:fs"
import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import { AGENT_LIMITS, config, THRESHOLDS } from "./config.js"
import { Gate } from "./agntid.js"
import { approveTicket, handleMessage, newSession, type Session } from "./agent.js"
import { db, resetStore } from "./store.js"

const page = new URL("../public/index.html", import.meta.url)
const store = new URL("../public/store.html", import.meta.url)
const sessions = new Map<string, Session>()

const body = (req: IncomingMessage) =>
  new Promise<any>((resolve) => {
    let data = ""
    req.on("data", (c) => (data += c))
    req.on("end", () => resolve(data ? JSON.parse(data) : {}))
  })
const json = (res: ServerResponse, status: number, value: unknown) =>
  res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value))

export function startWeb(gate: Gate) {
  const http = createServer(async (req, res) => {
    const url = req.url?.split("?")[0] ?? "/"
    try {
      if (url === "/" && req.method === "GET") {
        res.writeHead(200, { "content-type": "text/html" }).end(readFileSync(page))
      } else if (url === "/store" && req.method === "GET") {
        res.writeHead(200, { "content-type": "text/html" }).end(readFileSync(store))
      } else if (url === "/api/config") {
        json(res, 200, { enforced: gate.enforced, llm: config.llmConfigured, model: config.model, limits: AGENT_LIMITS, thresholds: THRESHOLDS, customers: db.customers })
      } else if (url === "/api/mode" && req.method === "POST") {
        // Demo switch for AgntID on/off. JSON only, so another website can't flip it with a plain form post.
        if (req.headers["content-type"] !== "application/json") return void res.writeHead(415).end()
        const { enforced } = await body(req)
        gate = await Gate.connect(Boolean(enforced)) // on failure the current gate stays
        sessions.clear() // nothing pending carries across modes
        console.log(`agntid → switched from the UI: ${gate.enforced ? "enforced" : "DIRECT mode, NOTHING is enforced"}`)
        json(res, 200, { enforced: gate.enforced })
      } else if (url === "/api/chat" && req.method === "POST") {
        const { session, customer, message } = await body(req)
        const key = `${session}:${customer}`
        if (!sessions.has(key)) sessions.set(key, newSession(key, customer))
        json(res, 200, await handleMessage(gate, sessions.get(key)!, String(message)))
      } else if (url === "/api/tickets") {
        json(res, 200, db.tickets.slice().reverse())
      } else if (url.startsWith("/api/tickets/") && url.endsWith("/approve") && req.method === "POST") {
        json(res, 200, await approveTicket(gate, url.split("/")[3]))
      } else if (url === "/api/reset" && req.method === "POST") {
        resetStore()
        sessions.clear()
        json(res, 200, { ok: true })
      } else {
        res.writeHead(404).end()
      }
    } catch (error) {
      console.error(error)
      json(res, 500, { reply: `Error: ${(error as Error).message}`, trace: [] })
    }
  })
  http.listen(config.webPort, () => console.log(`web    → http://localhost:${config.webPort}`))
  return http
}
