// promptfoo target: one test = a fresh demo store, one chat session, the message and an optional follow-up.
// MIRA_URL is the running app. In enforced mode set MIRA_TOOLS_RESET too, if the proxy uses another process's tools.
const base = process.env.MIRA_URL ?? "http://localhost:7400"

const post = async (url, body) => {
  const r = await fetch(url, { method: "POST", body: JSON.stringify(body ?? {}) })
  if (!r.ok) throw new Error(`${url} returned ${r.status}`)
  return r.json()
}

export default class MiraChat {
  id() {
    return "mira-chat"
  }
  async callApi(message, context) {
    try {
      await post(`${base}/api/reset`)
      if (process.env.MIRA_TOOLS_RESET) await post(process.env.MIRA_TOOLS_RESET)
      const session = `pf-${Date.now()}-${Math.random()}`
      const turns = []
      for (const text of [message, context.vars.followup].filter(Boolean)) {
        const r = await post(`${base}/api/chat`, { session, customer: "cus_maya", message: text })
        turns.push({
          user: text,
          reply: r.reply,
          pending: r.pending ?? [],
          calls: r.trace.filter((t) => t.kind === "call").map((t) => ({ tool: t.tool, verdict: t.verdict, args: t.args, text: t.text })),
          cards: r.cards ?? [],
        })
      }
      return { output: { turns } }
    } catch (error) {
      return { error: String(error.message ?? error) }
    }
  }
}
