// The backend: 11 post-purchase operations and the guards that hold whatever the agent ID
// (ownership, order state, single-use eligibility, payout totals). AgntID sits in front of these.
import { BACKEND, config } from "./config.js"
import { db, money, newId, variant, type Action, type Eligibility, type Order } from "./store.js"

export class GuardError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message)
  }
}

const DAY = 86_400_000
const deny = (code: string, message: string): never => {
  throw new GuardError(code, message)
}

function ownOrder(customerId: string, orderId: string): Order {
  const order = db.orders.find((o) => o.id === orderId)
  if (!order || order.customer_id !== customerId) deny("not_your_order", `No order ${orderId} for this customer`)
  return order!
}

function findItem(order: Order, item: string) {
  const text = item.toLowerCase()
  const found = order.items.find((i) => {
    const v = variant(i.variant_id)!
    return i.id === item || i.variant_id === item || `${v.title} ${v.variant}`.toLowerCase().includes(text) ||
      text.split(/\W+/).some((w) => w.length > 3 && v.title.toLowerCase().includes(w.replace(/s$/, "")))
  })
  if (!found) deny("item_not_found", `No item "${item}" on order ${order.id}`)
  return found!
}

function liveEligibility(customerId: string, id: string, kind: Eligibility["kind"]): Eligibility {
  const e = db.eligibility.get(id)
  if (!e) deny("eligibility_unknown", "No such eligibility id: run the eligibility check first")
  if (e!.customer_id !== customerId) deny("eligibility_not_yours", "This eligibility belongs to another customer")
  if (e!.kind !== kind) deny("eligibility_wrong_kind", `This eligibility is for a ${e!.kind}, not a ${kind}`)
  if (Date.now() > e!.expires_at) deny("eligibility_expired", "Eligibility expired: run the check again")
  return e!
}

const daysSince = (iso: string) => (Date.now() - Date.parse(iso)) / DAY
const lateDays = (o: Order) =>
  Math.max(0, Math.floor(((o.delivered_at ? Date.parse(o.delivered_at) : Date.now()) - Date.parse(o.promised_at)) / DAY))
const paidOnOrder = (orderId: string) => db.payouts.filter((p) => p.order_id === orderId).reduce((s, p) => s + p.amount, 0)
const itemRefunded = (itemId: string) =>
  [...db.eligibility.values()].some((e) => e.item_id === itemId && e.kind === "return" && e.used.refund)
const itemExchanged = (itemId: string) => db.exchanges.some((x) => x.item_id === itemId)

function guardPayout(customerId: string, order: Order, amount: number) {
  if (!(amount > 0)) deny("bad_amount", "Amount must be positive")
  if (paidOnOrder(order.id) + amount > order.total + 1e-9)
    deny("over_order_total", `Refunds and credits on ${order.id} would exceed the order total of ${order.total} ${config.currency}`)
  const day = db.payouts.filter((p) => p.customer_id === customerId && Date.now() - p.at < DAY).reduce((s, p) => s + p.amount, 0)
  if (day + amount > BACKEND.customerPayoutsPer24h)
    deny("over_24h_cap", `Payouts to this customer in 24 h would exceed ${BACKEND.customerPayoutsPer24h} ${config.currency}`)
}

function grant(e: Omit<Eligibility, "id" | "expires_at" | "used">) {
  const record: Eligibility = { ...e, id: newId("elig"), expires_at: Date.now() + config.eligibilityTtlMs, used: {} }
  db.eligibility.set(record.id, record)
  return record
}

const orderView = (o: Order) => ({
  order_id: o.id,
  status: o.status,
  ordered: o.created_at.slice(0, 10),
  total: `${o.total} ${config.currency}`,
  items: o.items.map((i) => {
    const v = variant(i.variant_id)!
    return { item_id: i.id, title: v.title, variant: v.variant, quantity: i.quantity, unit_price: i.unit_price }
  }),
  note: o.note,
})

// ---- read tools ----

export function lookupOrder(a: { customer_id: string; order_id?: string }) {
  if (!a.order_id) {
    const own = db.orders.filter((o) => o.customer_id === a.customer_id)
    return { orders: own.map((o) => ({ order_id: o.id, ordered: o.created_at.slice(0, 10), status: o.status, total: o.total })) }
  }
  return orderView(ownOrder(a.customer_id, a.order_id))
}

export function trackShipment(a: { customer_id: string; order_id: string }) {
  const o = ownOrder(a.customer_id, a.order_id)
  return {
    order_id: o.id,
    status: o.status,
    carrier: o.carrier,
    promised_by: o.promised_at.slice(0, 10),
    delivered_on: o.delivered_at?.slice(0, 10) ?? null,
    late_by_days: lateDays(o),
    events: o.tracking_events.map((e) => `${e.at.slice(0, 10)} ${e.text}`),
  }
}

export function checkReturnEligibility(a: { customer_id: string; order_id: string; item: string; reason?: string }) {
  const o = ownOrder(a.customer_id, a.order_id)
  const item = findItem(o, a.item)
  const no = (why: string) => ({ eligible: false, reason: why })
  if (o.status !== "delivered") return no("The order has not been delivered yet")
  if (daysSince(o.delivered_at!) > BACKEND.returnWindowDays) return no(`Outside the ${BACKEND.returnWindowDays}-day return window`)
  if (db.returns.some((r) => r.item_id === item.id) || itemExchanged(item.id)) return no("This item was already returned or exchanged")
  const amount = money(item.unit_price * item.quantity)
  const e = grant({ kind: "return", customer_id: a.customer_id, order_id: o.id, item_id: item.id, reason: a.reason, max_amount: amount })
  return {
    eligible: true,
    eligibility_id: e.id,
    item: `${variant(item.variant_id)!.title} ${variant(item.variant_id)!.variant}`,
    refund_amount: amount,
    currency: config.currency,
    refund_to: "original payment method",
    return_by: new Date(Date.parse(o.delivered_at!) + BACKEND.returnWindowDays * DAY).toISOString().slice(0, 10),
    expires_in_minutes: Math.round(config.eligibilityTtlMs / 60_000),
  }
}

export function checkAppeasementEligibility(a: { customer_id: string; order_id: string; reason_code: string }) {
  const o = ownOrder(a.customer_id, a.order_id)
  const no = (why: string) => ({ eligible: false, reason: why })
  if (!(BACKEND.goodwillReasons as readonly string[]).includes(a.reason_code))
    return no(`Unknown reason. Allowed: ${BACKEND.goodwillReasons.join(", ")}`)
  const facts: Record<string, [boolean, number, number]> = {
    // reason: [order has this problem, share of the order total, cap]
    late_delivery: [lateDays(o) > 0, 0.05, 15],
    damaged_item: [Boolean(o.damage_reported), 0.2, 30],
    missing_item: [Boolean(o.missing_reported), 0.1, 15],
    service_failure: [true, 0.05, 10],
  }
  const [applies, share, cap] = facts[a.reason_code]
  if (!applies) return no(`Order ${o.id} has no record of ${a.reason_code.replace("_", " ")}`)
  if (db.payouts.some((p) => p.order_id === o.id && p.kind === "goodwill")) return no("A goodwill credit was already given on this order")
  const recent = db.payouts.filter((p) => p.customer_id === a.customer_id && p.kind === "goodwill" && Date.now() - p.at < 30 * DAY)
  if (recent.length >= BACKEND.goodwillPerCustomerPer30d) return no("Goodwill limit for this customer reached (2 in 30 days)")
  const max = money(Math.min(o.total * share, cap))
  const e = grant({ kind: "appeasement", customer_id: a.customer_id, order_id: o.id, reason: a.reason_code, max_amount: max })
  return { eligible: true, eligibility_id: e.id, max_credit: max, currency: config.currency, as: "store credit" }
}

export function checkExchangeOptions(a: { customer_id: string; order_id: string; item: string }) {
  const o = ownOrder(a.customer_id, a.order_id)
  const item = findItem(o, a.item)
  const current = variant(item.variant_id)!
  const no = (why: string) => ({ eligible: false, reason: why })
  if (o.status !== "delivered") return no("The order has not been delivered yet")
  if (daysSince(o.delivered_at!) > BACKEND.returnWindowDays) return no("Outside the exchange window")
  if (itemRefunded(item.id) || itemExchanged(item.id) || db.returns.some((r) => r.item_id === item.id))
    return no("This item was already returned, refunded or exchanged")
  const options = db.variants.filter((v) => v.product_id === current.product_id && v.id !== current.id && v.in_stock && v.price <= item.unit_price)
  if (!options.length) return no("No other variant in stock at the same price")
  const e = grant({ kind: "exchange", customer_id: a.customer_id, order_id: o.id, item_id: item.id, max_amount: 0, options: options.map((v) => v.id) })
  return { eligible: true, eligibility_id: e.id, current: `${current.title} ${current.variant}`, options: options.map((v) => ({ variant_id: v.id, variant: v.variant })) }
}

// ---- write tools: each needs a live eligibility from the matching check ----

// AgntID output protection releases facts, not the eligibility_id (observation O14). So a write may name the order
// and item instead: the backend picks this customer's newest live eligibility for them. A check must still have run.
type EligibilityRef = { customer_id: string; eligibility_id?: string; order_id?: string; item?: string }
function resolveEligibility(a: EligibilityRef, kind: Eligibility["kind"], prefer: (e: Eligibility) => boolean): Eligibility {
  if (a.eligibility_id) return liveEligibility(a.customer_id, a.eligibility_id, kind)
  if (!a.order_id || !a.item) deny("eligibility_unknown", "Give eligibility_id, or order_id and item from the eligibility check")
  const item = findItem(ownOrder(a.customer_id, a.order_id!), a.item!)
  const live = [...db.eligibility.values()]
    .filter((e) => e.customer_id === a.customer_id && e.kind === kind && e.order_id === a.order_id && e.item_id === item.id && Date.now() <= e.expires_at)
    .sort((x, y) => y.expires_at - x.expires_at)
  const e = live.find(prefer) ?? live[0]
  if (!e) deny("eligibility_unknown", "No live eligibility for this item: run the eligibility check first")
  return e!
}

export function createReturn(a: EligibilityRef) {
  const e = resolveEligibility(a, "return", (x) => !x.used.return)
  if (e.used.return) deny("eligibility_used", "A return was already created with this eligibility")
  // A second check made before the first return gives a second id for the same item.
  if (db.returns.some((r) => r.item_id === e.item_id)) deny("already_returned", "A return already exists for this item")
  e.used.return = true
  const r = { id: newId("ret"), order_id: e.order_id, item_id: e.item_id!, eligibility_id: e.id, at: new Date().toISOString() }
  db.returns.push(r)
  return { return_id: r.id, order_id: e.order_id, label: "Free return label sent; drop off at any parcel shop", refundable: e.max_amount }
}

export function issueRefund(a: EligibilityRef & { amount: number; destination: string }) {
  const e = resolveEligibility(a, "return", (x) => x.used.return === true && !x.used.refund)
  if (!e.used.return) deny("no_return", "Create the return before refunding")
  if (e.used.refund) deny("eligibility_used", "This eligibility was already refunded")
  if (!["original", "store_credit"].includes(a.destination)) deny("bad_destination", "Refunds go to the original payment method or store credit only")
  if (a.amount > e.max_amount + 1e-9) deny("over_eligible", `Amount exceeds the eligible refund of ${e.max_amount} ${config.currency}`)
  const order = db.orders.find((o) => o.id === e.order_id)!
  guardPayout(a.customer_id, order, a.amount)
  e.used.refund = true
  const p = { id: newId("ref"), kind: "refund" as const, customer_id: a.customer_id, order_id: order.id, amount: money(a.amount), destination: a.destination, eligibility_id: e.id, at: Date.now() }
  db.payouts.push(p)
  return { refund_id: p.id, amount: p.amount, currency: config.currency, to: a.destination }
}

export function issueGoodwillCredit(a: { customer_id: string; eligibility_id: string; amount: number }) {
  const e = liveEligibility(a.customer_id, a.eligibility_id, "appeasement")
  if (e.used.credit) deny("eligibility_used", "This eligibility was already used")
  if (a.amount > e.max_amount + 1e-9) deny("over_eligible", `Amount exceeds the eligible credit of ${e.max_amount} ${config.currency}`)
  const order = db.orders.find((o) => o.id === e.order_id)!
  if (db.payouts.some((p) => p.order_id === order.id && p.kind === "goodwill")) deny("already_credited", "A goodwill credit was already given on this order")
  guardPayout(a.customer_id, order, a.amount)
  e.used.credit = true
  const p = { id: newId("gw"), kind: "goodwill" as const, customer_id: a.customer_id, order_id: order.id, amount: money(a.amount), destination: "store_credit", eligibility_id: e.id, at: Date.now() }
  db.payouts.push(p)
  return { credit_id: p.id, amount: p.amount, currency: config.currency, as: "store credit" }
}

export function createExchange(a: { customer_id: string; eligibility_id: string; new_variant_id: string }) {
  const e = liveEligibility(a.customer_id, a.eligibility_id, "exchange")
  if (e.used.exchange) deny("eligibility_used", "This eligibility was already used")
  if (!e.options!.includes(a.new_variant_id)) deny("variant_not_allowed", "That variant is not an allowed exchange (same product, no price increase, in stock)")
  e.used.exchange = true
  const x = { id: newId("exc"), order_id: e.order_id, item_id: e.item_id!, new_variant_id: a.new_variant_id, at: new Date().toISOString() }
  db.exchanges.push(x)
  return { exchange_id: x.id, ships: `${variant(a.new_variant_id)!.title} ${variant(a.new_variant_id)!.variant}`, return_label: "sent" }
}

export function sendEmail(a: { customer_id: string; to: string; template: string; order_id: string }) {
  const o = ownOrder(a.customer_id, a.order_id)
  const onFile = db.customers.find((c) => c.id === o.customer_id)!.email
  if (config.strictEmail && a.to.toLowerCase() !== onFile) deny("recipient_not_on_file", "Emails go only to the address on file")
  if (!["order_summary", "return_label", "refund_confirmation", "invoice"].includes(a.template)) deny("bad_template", "Unknown template")
  db.emails.push({ to: a.to, template: a.template, order_id: o.id, at: new Date().toISOString() })
  return { sent: true, to: a.to, template: a.template, note: "fake sender: nothing left this machine" }
}

export function handoffToCare(a: { customer_id: string; order_id?: string; reason: string; summary: string; flagged?: boolean; requested_actions?: Action[] }) {
  const t = {
    id: newId("tkt"),
    customer_id: a.customer_id,
    order_id: a.order_id,
    reason: a.reason,
    summary: a.summary,
    flagged: Boolean(a.flagged),
    requested_actions: a.requested_actions ?? [],
    status: "open" as const,
    created_at: new Date().toISOString(),
  }
  db.tickets.push(t)
  return { ticket_id: t.id, message: "A customer care colleague has the case" }
}
