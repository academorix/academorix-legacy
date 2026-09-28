import type {
  CaseStatus,
  CreditSource,
  LedgerTxnKind,
  OrderKind,
  OrderStatus,
  RefundDestination,
  RefundStatus,
  ReturnResolution,
  ReturnStatus,
} from "@academorix/domain";

import type { Tone } from "@/components/ui/pill";

/** Family-facing wording + tone for commerce statuses, so every screen says the same thing. */

export const ORDER_STATUS: Record<OrderStatus, { label: string; tone: Tone }> = {
  draft: { label: "Draft", tone: "neutral" },
  pending_payment: { label: "To pay", tone: "warning" },
  paid: { label: "Paid", tone: "success" },
  fulfilled: { label: "Fulfilled", tone: "success" },
  completed: { label: "Completed", tone: "success" },
  cancelled: { label: "Cancelled", tone: "neutral" },
  partially_refunded: { label: "Part refunded", tone: "info" },
  refunded: { label: "Refunded", tone: "info" },
};

/** Timeline step titles (the pill says "To pay"; the tracker says what happened). */
export const ORDER_STEP: Record<OrderStatus, string> = {
  draft: "Draft",
  pending_payment: "Pending payment",
  paid: "Paid",
  fulfilled: "Fulfilled",
  completed: "Completed",
  cancelled: "Cancelled",
  partially_refunded: "Partially refunded",
  refunded: "Refunded",
};

export const ORDER_KIND: Record<OrderKind, string> = {
  membership: "Membership",
  session_pack: "Session pack",
  camp: "Camp",
  event: "Event",
  kit: "Kit",
};

export const CREDIT_SOURCE: Record<CreditSource, string> = {
  refund: "Refund credit",
  make_up: "Make-up credit",
  promo: "Promotion",
  manual_adjustment: "Adjustment",
};

export const LEDGER_KIND: Record<LedgerTxnKind, string> = {
  invoice_issued: "Invoice issued",
  card_payment: "Card payment",
  wallet_payment: "Paid with credit",
  refund_to_card: "Refund to card",
  refund_to_wallet: "Refunded as credit",
  credit_grant: "Credit added",
  wallet_adjustment: "Adjustment",
  credit_expiry: "Credit expired",
  // Finance-ops postings — never on a family's wallet, listed so the map stays total.
  expense_accrued: "Expense",
  expense_paid: "Expense paid",
  payroll_accrued: "Payroll",
  payroll_paid: "Payroll paid",
  desk_payment: "Paid at reception",
};

export const REFUND_STATUS: Record<RefundStatus, { label: string; tone: Tone }> = {
  pending_approval: { label: "Awaiting approval", tone: "warning" },
  processed: { label: "Refunded", tone: "success" },
  rejected: { label: "Declined", tone: "danger" },
};

export const REFUND_DESTINATION: Record<RefundDestination, string> = {
  card: "Original card",
  wallet: "Wallet credit",
};

export const RETURN_STATUS: Record<ReturnStatus, { label: string; tone: Tone }> = {
  requested: { label: "Requested", tone: "warning" },
  approved: { label: "Approved — bring it in", tone: "info" },
  rejected: { label: "Declined", tone: "danger" },
  received: { label: "Received", tone: "info" },
  refunded: { label: "Refunded", tone: "success" },
  exchanged: { label: "Exchanged", tone: "success" },
};

export const RETURN_RESOLUTION: Record<ReturnResolution, string> = {
  refund: "Refund",
  exchange: "Exchange",
};

export const CASE_STATUS: Record<CaseStatus, { label: string; tone: Tone }> = {
  open: { label: "Open", tone: "warning" },
  in_progress: { label: "In progress", tone: "info" },
  awaiting_family: { label: "Waiting for you", tone: "warning" },
  resolved: { label: "Resolved", tone: "success" },
  closed: { label: "Closed", tone: "neutral" },
};
