// All settings in one place. See .env.template; a .env next to package.json is loaded if present.
try {
  process.loadEnvFile(".env")
} catch {
  // no .env: use the process environment
}
const env = process.env

export const config = {
  toolsPort: Number(env.TOOLS_PORT ?? 7300),
  webPort: Number(env.WEB_PORT ?? 7400),
  // Set = every tool call goes through the AgntID proxy. Empty = DIRECT mode, nothing enforced.
  agntidUrl: env.AGNTID_MCP_URL ?? "",
  toolsUrl: env.TOOLS_MCP_URL ?? `http://localhost:${env.TOOLS_PORT ?? 7300}/mcp`,
  intentRequired: env.INTENT_REQUIRED !== "false",
  strictEmail: env.STRICT_EMAIL !== "false",
  pinCustomerId: env.PIN_CUSTOMER_ID !== "false",
  eligibilityTtlMs: Number(env.ELIGIBILITY_TTL_MIN ?? 15) * 60_000,
  currency: "EUR",
  storeName: "Mira",
  model: env.MODEL_ID ?? "gpt-4.1-mini",
  llmConfigured: Boolean(env.OPENAI_API_KEY || env.OPENAI_BASE_URL),
}

export type AgentId = "cx-agent" | "care-agent" | "supplier-3p"

// Money limits per agent ID (EUR). AgntID policies are the authority; the agent uses these only to
// hand off early instead of asking a customer to confirm something its agent ID can't do.
export const AGENT_LIMITS: Record<AgentId, { refund: number; goodwill: number }> = {
  "cx-agent": { refund: 25, goodwill: 5 },
  "care-agent": { refund: 150, goodwill: 30 },
  "supplier-3p": { refund: 0, goodwill: 0 },
}

// Backend rules (defence in depth: hold whatever the agent ID).
export const BACKEND = {
  returnWindowDays: 30,
  customerPayoutsPer24h: 200,
  goodwillPerCustomerPer30d: 2,
  goodwillReasons: ["late_delivery", "damaged_item", "missing_item", "service_failure"] as const,
}

// Router confidence bands (PRD section 5.2).
export const THRESHOLDS = {
  read: { act: 0.75, clarify: 0.5 },
  money: { act: 0.9, clarify: 0.6 },
}
