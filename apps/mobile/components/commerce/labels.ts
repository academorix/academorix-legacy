import type {
  CaseStatus,
  CreditSource,
  LedgerTxnKind,
  OrderKind,
  OrderStatus,
  RefundDestination,
  RefundReason,
  RefundStatus,
  ReturnReason,
  ReturnResolution,
  ReturnStatus,
} from "@academorix/domain";

import type { Tone } from "@/components/ui/pill";
import type { AcademorixMessageKey } from "@/lib/message";

type Labelled = { labelKey: AcademorixMessageKey; tone: Tone };

/**
 * Family-facing wording + tone for commerce statuses, so every screen says the same thing.
 * Wording is a catalog key: render with `t(entry.labelKey)` / `t(MAP_KEY[x])`.
 */

export const ORDER_STATUS: Record<OrderStatus, Labelled> = {
  draft: { labelKey: "mobile.labels.state.draft", tone: "neutral" },
  pending_payment: { labelKey: "mobile.labels.order.toPay", tone: "warning" },
  paid: { labelKey: "mobile.labels.state.paid", tone: "success" },
  fulfilled: { labelKey: "mobile.labels.order.fulfilled", tone: "success" },
  completed: { labelKey: "mobile.labels.order.completed", tone: "success" },
  cancelled: { labelKey: "mobile.labels.state.cancelled", tone: "neutral" },
  partially_refunded: { labelKey: "mobile.labels.order.partRefunded", tone: "info" },
  refunded: { labelKey: "mobile.labels.state.refunded", tone: "info" },
};

/** Timeline step titles (the pill says "To pay"; the tracker says what happened). */
export const ORDER_STEP_KEY: Record<OrderStatus, AcademorixMessageKey> = {
  draft: "mobile.labels.state.draft",
  pending_payment: "mobile.labels.order.pendingPayment",
  paid: "mobile.labels.state.paid",
  fulfilled: "mobile.labels.order.fulfilled",
  completed: "mobile.labels.order.completed",
  cancelled: "mobile.labels.state.cancelled",
  partially_refunded: "mobile.labels.order.partiallyRefunded",
  refunded: "mobile.labels.state.refunded",
};

export const ORDER_KIND_KEY: Record<OrderKind, AcademorixMessageKey> = {
  membership: "mobile.labels.orderKind.membership",
  session_pack: "mobile.labels.orderKind.sessionPack",
  camp: "mobile.labels.orderKind.camp",
  event: "mobile.labels.orderKind.event",
  kit: "mobile.labels.orderKind.kit",
};

export const CREDIT_SOURCE_KEY: Record<CreditSource, AcademorixMessageKey> = {
  refund: "mobile.labels.creditSource.refund",
  make_up: "mobile.labels.creditSource.makeUp",
  promo: "mobile.labels.creditSource.promo",
  manual_adjustment: "mobile.labels.state.adjustment",
};

export const LEDGER_KIND_KEY: Record<LedgerTxnKind, AcademorixMessageKey> = {
  invoice_issued: "mobile.labels.ledger.invoiceIssued",
  card_payment: "mobile.labels.ledger.cardPayment",
  wallet_payment: "mobile.labels.ledger.walletPayment",
  refund_to_card: "mobile.labels.ledger.refundToCard",
  refund_to_wallet: "mobile.labels.ledger.refundToWallet",
  credit_grant: "mobile.labels.ledger.creditGrant",
  wallet_adjustment: "mobile.labels.state.adjustment",
  credit_expiry: "mobile.labels.ledger.creditExpiry",
  // Finance-ops postings — never on a family's wallet, listed so the map stays total.
  expense_accrued: "mobile.labels.ledger.expenseAccrued",
  expense_paid: "mobile.labels.ledger.expensePaid",
  payroll_accrued: "mobile.labels.ledger.payrollAccrued",
  payroll_paid: "mobile.labels.ledger.payrollPaid",
  desk_payment: "mobile.labels.ledger.deskPayment",
  // Academorix Pay (Connect) postings — on the academy's books, not a family's wallet.
  platform_fee: "mobile.labels.ledger.platformFee",
  processing_fee: "mobile.labels.ledger.processingFee",
  payout: "mobile.labels.ledger.payout",
  payout_reversed: "mobile.labels.ledger.payoutReversed",
  // Deferred revenue (spec 058 E.17): on the academy books, never a family wallet.
  revenue_deferred: "mobile.labels.ledger.revenueDeferred",
  revenue_recognised: "mobile.labels.ledger.revenueRecognised",
  revenue_reversed: "mobile.labels.ledger.revenueReversed",
  deferred_breakage: "mobile.labels.ledger.deferredBreakage",
  // Money corrections (refunds paid out by hand, reversals, credited balances, disputes): the
  // academy's books; a family sees the invoice and the refund instead.
  refund_to_payout: "mobile.labels.ledger.refundToPayout",
  refund_paid_out: "mobile.labels.ledger.refundPaidOut",
  payment_reversal: "mobile.labels.ledger.paymentReversal",
  invoice_credit: "mobile.labels.ledger.invoiceCredit",
  dispute_funds: "mobile.labels.ledger.disputeFunds",
};

export const REFUND_STATUS: Record<RefundStatus, Labelled> = {
  pending_approval: { labelKey: "mobile.labels.refund.pendingApproval", tone: "warning" },
  processed: { labelKey: "mobile.labels.state.refunded", tone: "success" },
  rejected: { labelKey: "mobile.labels.state.declined", tone: "danger" },
  failed: { labelKey: "mobile.labels.refund.failed", tone: "danger" },
};

export const REFUND_DESTINATION_KEY: Record<RefundDestination, AcademorixMessageKey> = {
  card: "mobile.labels.refundDestination.card",
  wallet: "mobile.labels.refundDestination.wallet",
  cash: "mobile.labels.refundDestination.cash",
  bank_transfer: "mobile.labels.refundDestination.bankTransfer",
  card_terminal: "mobile.labels.refundDestination.cardTerminal",
};

export const RETURN_STATUS: Record<ReturnStatus, Labelled> = {
  requested: { labelKey: "mobile.labels.return.requested", tone: "warning" },
  approved: { labelKey: "mobile.labels.return.approved", tone: "info" },
  rejected: { labelKey: "mobile.labels.state.declined", tone: "danger" },
  received: { labelKey: "mobile.labels.return.received", tone: "info" },
  refunded: { labelKey: "mobile.labels.state.refunded", tone: "success" },
  exchanged: { labelKey: "mobile.labels.return.exchanged", tone: "success" },
};

export const RETURN_RESOLUTION_KEY: Record<ReturnResolution, AcademorixMessageKey> = {
  refund: "mobile.labels.returnResolution.refund",
  exchange: "mobile.labels.returnResolution.exchange",
};

export const REFUND_REASON_KEY: Record<RefundReason, AcademorixMessageKey> = {
  session_cancelled: "mobile.refund.reason.sessionCancelled",
  duplicate_charge: "mobile.refund.reason.duplicateCharge",
  billing_error: "mobile.refund.reason.billingError",
  injury_medical: "mobile.refund.reason.injuryMedical",
  relocation: "mobile.refund.reason.relocation",
  service_quality: "mobile.refund.reason.serviceQuality",
  kit_return: "mobile.refund.reason.kitReturn",
  goodwill: "mobile.refund.reason.goodwill",
  other: "mobile.refund.reason.other",
};

export const RETURN_REASON_KEY: Record<ReturnReason, AcademorixMessageKey> = {
  wrong_size: "mobile.return.reason.wrongSize",
  damaged: "mobile.return.reason.damaged",
  not_as_described: "mobile.return.reason.notAsDescribed",
  changed_mind: "mobile.return.reason.changedMind",
  other: "mobile.return.reason.other",
};

export const CASE_STATUS: Record<CaseStatus, Labelled> = {
  open: { labelKey: "mobile.labels.case.open", tone: "warning" },
  in_progress: { labelKey: "mobile.labels.case.inProgress", tone: "info" },
  awaiting_family: { labelKey: "mobile.labels.case.awaitingFamily", tone: "warning" },
  resolved: { labelKey: "mobile.labels.case.resolved", tone: "success" },
  closed: { labelKey: "mobile.labels.case.closed", tone: "neutral" },
};
