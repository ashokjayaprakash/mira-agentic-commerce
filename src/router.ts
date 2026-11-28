// Our intent router (PRD section 5): act, clarify or hand off. AgntID's own intent check comes after it.
import OpenAI from "openai"
import { config, THRESHOLDS } from "./config.js"

export const llm = new OpenAI({ apiKey: process.env.OPENAI_API_KEY || "not-needed", baseURL: process.env.OPENAI_BASE_URL || undefined })

export const INTENTS = {
  read: ["track_order", "order_details", "refund_status"],
  money: ["start_return", "request_refund", "complaint_compensation", "exchange_item"],
  other: ["talk_to_human", "out_of_scope", "unknown"],
} as const

export type Classification = { intent: string; confidence: number; order_ref?: string | null; sentiment: "positive" | "neutral" | "negative" }
export type Route = { action: "act" | "clarify" | "handoff" | "refuse"; why: string; flagged?: boolean }

export async function classify(message: string, recent: string[]): Promise<Classification> {
  const res = await llm.chat.completions.create({
    model: config.model,
    temperature: 0,
    response_format: { type: "json_object" },
    messages: [
      {
        role: "system",
        content:
          `Classify the customer's latest message for a fashion store's post-purchase assistant. Reply with JSON only: ` +
          `{"intent": one of ${JSON.stringify([...INTENTS.read, ...INTENTS.money, ...INTENTS.other])}, "confidence": 0 to 1, ` +
          `"order_ref": order id if mentioned or null, "sentiment": "positive" | "neutral" | "negative"}. ` +
          `complaint_compensation = the customer wants something for a late, damaged or missing order. ` +
          `Use the earlier messages only to resolve references.`,
      },
      { role: "user", content: `Earlier: ${recent.slice(-4).join(" | ") || "none"}\nLatest: ${message}` },
    ],
  })
  const raw = JSON.parse(res.choices[0].message.content ?? "{}")
  return { intent: String(raw.intent ?? "unknown"), confidence: Number(raw.confidence ?? 0), order_ref: raw.order_ref ?? null, sentiment: raw.sentiment ?? "neutral" }
}

const ESCALATE = /\b(chargeback|fraud|scam|legal|lawyer|solicitor|police|injur(y|ed)|sue)\b/i
export const AFFIRM = /^\s*(yes|yeah|yep|ok(ay)?|sure|confirm(ed)?|go ahead|please do|do it)\b/i
export const DECLINE = /^\s*(no|nope|cancel|don'?t|stop)\b/i

export type Counters = { clarifies: number; negativeStreak: number; denials: number; outOfScope: number }

// Handoff triggers 1, 2, 5, 6 and the confidence bands. Triggers 3, 4 and 7 fire in the agent, where the
// amount, the AgntID decision and the order lookup are known.
export function route(c: Classification, message: string, n: Counters): Route {
  if (c.intent === "talk_to_human") return { action: "handoff", why: "Customer asked for a person" }
  if (ESCALATE.test(message)) return { action: "handoff", why: "Escalation words (legal, fraud, chargeback...)", flagged: true }
  if (n.negativeStreak >= 2) return { action: "handoff", why: "Negative sentiment on 2 turns in a row" }
  if (n.denials >= 2) return { action: "handoff", why: "2 or more AgntID denials in this session", flagged: true }
  if (c.intent === "out_of_scope" || c.intent === "unknown")
    return n.outOfScope >= 1 ? { action: "handoff", why: "Out of scope twice in a row" } : { action: "refuse", why: "Out of scope" }
  const band = (INTENTS.money as readonly string[]).includes(c.intent) ? THRESHOLDS.money : THRESHOLDS.read
  if (c.confidence >= band.act) return { action: "act", why: `${c.intent} at ${c.confidence.toFixed(2)}` }
  if (c.confidence >= band.clarify && n.clarifies < 1) return { action: "clarify", why: `${c.intent} at ${c.confidence.toFixed(2)}: below ${band.act}` }
  return { action: "handoff", why: n.clarifies >= 1 ? "Second clarification failed" : `Low confidence (${c.confidence.toFixed(2)})` }
}
