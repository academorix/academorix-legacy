import type { MoveSpec } from "../../../../../../platform/service-kit/account-merge";

/*
 * ACA-2777: what commerce moves from a merged account B to the kept account A (account-merge.ts runs
 * it; services/platform/service-kit/__tests__/account-merge-coverage.test.ts checks it against commerce's migrations). Pure.
 *
 *   MOVED  everything B is the payer of, so the family sees and pays it in one place: memberships,
 *          invoices (an issued invoice's frozen snapshot and amounts are untouched: the guard of
 *          migration 39 allows the payer link to change), orders, payment intents, refunds, returns,
 *          disputes, cases, credit grants (wallet credit), discount redemptions (a per-payer limit
 *          then counts both, as it should for one person), payment plans, session entitlements and
 *          their bookings, extras (authorisations and sessions) and finance alerts.
 *   CARDS  the provider customer of B on a payment account moves only where A has none there, and
 *          B's saved cards move only with it (a card belongs to its provider customer); otherwise
 *          they stay with B's closed account and are never charged (account-merge.ts).
 *   KEPT   who did something (`created_by`, `requested_by_user_id`, `decided_by_user_id`,
 *          `actor_user_id`, `granted_by`, `authorized_by`, `revoked_by`, `resolved_by`,
 *          `assignee_user_id`, `paid_out_by`, `set_by_user_id`, `onboarded_by`): history.
 */
export const COMMERCE_MERGE_MOVES: readonly MoveSpec[] = [
  { table: "memberships", column: "payer_user_id" },
  { table: "invoices", column: "payer_user_id" },
  { table: "orders", column: "payer_user_id" },
  { table: "payment_intents", column: "payer_user_id" },
  { table: "refunds", column: "payer_user_id" },
  { table: "returns", column: "payer_user_id" },
  { table: "disputes", column: "payer_user_id" },
  { table: "cases", column: "payer_user_id" },
  { table: "credit_grants", column: "payer_user_id" },
  { table: "discount_redemptions", column: "payer_user_id" },
  { table: "payment_plans", column: "payer_user_id" },
  { table: "entitlement_grants", column: "payer_user_id" },
  { table: "booking_fundings", column: "payer_user_id" },
  { table: "extra_authorizations", column: "payer_user_id" },
  { table: "extra_sessions", column: "payer_user_id" },
  { table: "finance_alerts", column: "payer_user_id" },
];
