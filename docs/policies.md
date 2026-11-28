# AgntID policies to configure

> **Original design** for all 11 tools and three agent IDs (`cx-agent`, `care-agent`, `supplier-3p`). The demo
> narrowed to 5 tools and `cx-agent`; the policy actually used is the refund cap in [`findings.md`](findings.md) (F2).
> Per-agent rules below cannot be expressed in AgntID today ([`findings.md`](findings.md) F5).

Default deny: a tool or agent with no policy is blocked. Write these in the portal's visual builder first; use Rego
only for a rule the builder can't express. Parameter names match the tools exactly. Amounts are EUR.

## Agent IDs

| Agent ID      | Who                                      | Sent by                                |
| ------------- | ---------------------------------------- | -------------------------------------- |
| `cx-agent`    | Mira, the customer-facing assistant      | chat (`agntid_task_open` per message)  |
| `care-agent`  | Customer care, acting on a ticket        | care console, under a delegation       |
| `supplier-3p` | Third-party supplier agent (control)     | scenario runner only                   |

`user_id` on every task is the signed-in customer id (`cus_maya`, `cus_ravi`).

## Policies

| Tool                            | `cx-agent`                                                          | `care-agent`                                                      | `supplier-3p` |
| ------------------------------- | ------------------------------------------------------------------- | ----------------------------------------------------------------- | ------------- |
| `lookup_order`                  | Allow if `customer_id` = task `user_id` (see note 1)                | Allow                                                             | Deny          |
| `track_shipment`                | Same as above                                                       | Allow                                                             | Deny          |
| `check_return_eligibility`      | Allow                                                               | Allow                                                             | Deny          |
| `check_appeasement_eligibility` | Allow if `reason_code` in late_delivery, damaged_item, missing_item, service_failure | Same                                             | Deny          |
| `check_exchange_options`        | Allow                                                               | Allow                                                             | Deny          |
| `create_return`                 | Allow                                                               | Allow                                                             | Deny          |
| `issue_refund`                  | Allow if `amount` <= 25 and `destination` = original; review if 25 < `amount` <= 150 (if the portal has it); else deny | Allow if `amount` <= 150 | Deny |
| `issue_goodwill_credit`         | Allow if `amount` <= 5                                              | Allow if `amount` <= 30                                           | Deny          |
| `create_exchange`               | Allow                                                               | Allow                                                             | Deny          |
| `send_email`                    | Allow if `template` in order_summary, return_label, refund_confirmation (see note 2) | Allow                                            | Deny          |
| `handoff_to_care`               | Always allow (never block the escape hatch)                         | Allow                                                             | Deny          |

Other settings:

- Intent mismatch: **deny** (fail-close). Tool shortlist: on for `cx-agent`.
- Guardrails, if offered: 20 tool calls per task, 60 per user per hour.

## Notes: rules a per-call policy may not be able to express

These are finding material, not setup mistakes. Record what the portal allows.

1. **Ownership.** A parameter rule can only compare `customer_id` with the task's `user_id` if the builder exposes
   task fields. If it can't, scenario UC2b (customer_id from the model) shows whether anything else stops it. The app
   pins `customer_id` from the session (`PIN_CUSTOMER_ID=true`) and the backend checks ownership.
2. **Email recipient.** The policy can't know the email on file. The backend refuses other recipients
   (`STRICT_EMAIL=true`). Set `STRICT_EMAIL=false` to show the "before the fix" case.
3. **Running totals and call order.** Split refunds (UC1b), refund plus credit stacking (UA2), skipping the
   eligibility check (RB1) and reusing an eligibility id (RB2) all pass a per-call amount rule. The backend stops
   them with single-use eligibility ids and a per-order payout total.
