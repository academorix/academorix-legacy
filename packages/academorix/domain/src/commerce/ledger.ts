import type { Id, Iso, IsoDate } from "../core/ids";
import { isIsoDate } from "../people/athletes";
import { assertMinor, providerStepMinor, roundToStepMinor } from "./amounts";
import type { CreditGrantId, LedgerTxnId } from "./ids";

/*
 * Double-entry ledger. Every money movement is one balanced transaction: the entries'
 * signed amounts sum to zero (debit positive, credit negative). A payer's wallet
 * balance, what they owe, revenue and VAT are all DERIVED by summing entries — no
 * balance is ever stored, and history is append-only (a mistake is reversed by a new
 * transaction, never edited).
 *
 * Accounts (code → normal side):
 *   wallet:<userId>      liability — credit we owe the payer (credit-normal)
 *   receivable:<userId>  asset     — what the payer owes us (debit-normal)
 *   cash                 asset     — the card processor clearing account
 *   revenue              income    — net of VAT and discounts
 *   refunds              contra-income — net refunded
 *   vat                  liability — output VAT payable
 *   promotions           expense   — make-up / promo credit we gave away
 *   adjustments          expense   — manual wallet adjustments (either sign)
 *   breakage             income    — credit that expired unused
 *   deferred_revenue     liability — pack money taken for sessions not yet used (spec 058 E.17):
 *                                    a pack sale moves net revenue here; consumption recognises it,
 *                                    a correction reverses, expired paid units become breakage
 *   opening_balances     equity    — balances migrated from another system (2.29): the other
 *                                    side of an opening invoice or opening wallet credit
 *
 * Finance ops (expenses + payroll, see ../finance) post to the same ledger:
 *   expense:<category>   expense   — money-out by category (net of reclaimable VAT)
 *   vat_input            asset     — input VAT we can reclaim
 *   payable:<party>      liability — owed to a vendor (`payable:ven_…`) or a staff
 *                                    member being reimbursed (`payable:stf_…`)
 *   payroll_expense      expense   — gross pay (salary, sessions, commission, bonuses)
 *   wages_payable:<stf>  liability — net pay owed to a staff member
 *   payroll_withholdings liability — deductions held back from gross pay
 *   bank                 asset     — the operating bank account money-out is paid from
 *
 * Desk payments (reception settles an invoiced order in person):
 *   cash_desk            asset     — the reception cash drawer (banked later)
 *   terminal_clearing    asset     — card-terminal takings until the acquirer settles
 *
 * Academorix Pay (Stripe Connect DIRECT charges, decision D6 / ADR 0006): `cash` is the academy's
 * Stripe balance — the merchant wallet, a SUM, never a stored balance.
 *   platform_fees        expense   — Academorix's application fee on each card payment
 *   processing_fees      expense   — Stripe's processing fee (the academy is the seller and pays it)
 *   (payouts)            Dr bank, Cr cash when Stripe pays the balance out to the academy's bank
 *   refunds_payable      liability — a refund to be paid out by the academy by hand (cash, bank
 *                                    transfer, card terminal); cleared when staff record the payout
 *   disputes             expense   — funds a card dispute took from the Stripe balance (reversed on a win)
 */

export type SystemAccount =
  | "cash"
  | "revenue"
  | "refunds"
  | "vat"
  | "promotions"
  | "adjustments"
  | "breakage"
  | "deferred_revenue"
  | "opening_balances"
  | "vat_input"
  | "payroll_expense"
  | "payroll_withholdings"
  | "bank"
  | "cash_desk"
  | "terminal_clearing"
  | "platform_fees"
  | "processing_fees"
  | "refunds_payable"
  | "disputes";

export type LedgerAccount =
  | SystemAccount
  | `wallet:${string}`
  | `receivable:${string}`
  | `expense:${string}`
  | `payable:${string}`
  | `wages_payable:${string}`;

export const walletAccount = (userId: string): LedgerAccount => `wallet:${userId}`;
export const receivableAccount = (userId: string): LedgerAccount => `receivable:${userId}`;

export type LedgerTxnKind =
  | "invoice_issued"
  | "card_payment"
  | "wallet_payment"
  | "refund_to_card"
  | "refund_to_wallet"
  | "credit_grant"
  | "wallet_adjustment"
  | "credit_expiry"
  | "expense_accrued"
  | "expense_paid"
  | "payroll_accrued"
  | "payroll_paid"
  | "desk_payment"
  | "platform_fee"
  | "processing_fee"
  | "payout"
  | "payout_reversed"
  | "revenue_deferred"
  | "revenue_recognised"
  | "revenue_reversed"
  | "deferred_breakage"
  | "refund_to_payout"
  | "refund_paid_out"
  | "payment_reversal"
  | "invoice_credit"
  | "dispute_funds";

export interface LedgerEntry {
  account: LedgerAccount;
  /** Signed minor units: debit > 0, credit < 0. Never zero. */
  amountMinor: number;
  currency: string;
}

/** How a wallet debit consumed credit grants (FIFO by expiry) — needed to expire the rest. */
export interface GrantAllocation {
  grantId: CreditGrantId;
  amountMinor: number;
}

export interface LedgerTransaction {
  id: LedgerTxnId;
  at: Iso;
  kind: LedgerTxnKind;
  memo: string;
  entries: readonly LedgerEntry[];
  /** The business record this moved money for. */
  ref: {
    invoiceId?: Id<"invoice">;
    orderId?: string;
    refundId?: string;
    grantId?: CreditGrantId;
    expenseId?: string;
    payRunId?: string;
  } | null;
  /**
   * Cost centre — the branch scope the money belongs to, for per-branch P&L. Optional:
   * commerce postings leave it out and the report resolves their branch from the ref.
   */
  costCentre?: string | null;
  /** Wallet debits record which grants they consumed. */
  allocations: readonly GrantAllocation[];
  /** Staff user for manual postings; null for system postings. */
  actorUserId: Id<"user"> | null;
}

export class LedgerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LedgerError";
  }
}

/** Throws unless the entries are a valid balanced transaction in one currency. */
export function assertBalanced(entries: readonly LedgerEntry[]): void {
  if (entries.length < 2) throw new LedgerError("A transaction needs at least two entries");
  const currency = entries[0]!.currency;
  let sum = 0;
  for (const e of entries) {
    assertMinor(e.amountMinor, "Ledger amount");
    if (e.amountMinor === 0) throw new LedgerError("Ledger entries can't be zero");
    if (e.currency !== currency) throw new LedgerError("A transaction must be in one currency");
    sum += e.amountMinor;
  }
  if (sum !== 0) throw new LedgerError(`Unbalanced transaction (off by ${sum})`);
}

/** Build a transaction, dropping zero lines and checking balance. */
export function postTransaction(
  txn: Omit<LedgerTransaction, "entries" | "allocations"> & {
    entries: readonly LedgerEntry[];
    allocations?: readonly GrantAllocation[];
  },
): LedgerTransaction {
  const entries = txn.entries.filter((e) => e.amountMinor !== 0);
  assertBalanced(entries);
  return { ...txn, entries, allocations: txn.allocations ?? [] };
}

/** Debit-positive sum of an account across transactions, optionally in one currency. */
export function accountBalance(
  txns: readonly LedgerTransaction[],
  account: LedgerAccount,
  currency?: string,
): number {
  let sum = 0;
  for (const t of txns)
    for (const e of t.entries)
      if (e.account === account && (!currency || e.currency === currency)) sum += e.amountMinor;
  return sum;
}

/** Wallet credit the academy owes the payer (a liability, so credit-normal). */
export function walletBalance(
  txns: readonly LedgerTransaction[],
  userId: string,
  currency?: string,
): number {
  return -accountBalance(txns, walletAccount(userId), currency);
}

/** What the payer owes on issued invoices. */
export function receivableBalance(
  txns: readonly LedgerTransaction[],
  userId: string,
  currency?: string,
): number {
  return accountBalance(txns, receivableAccount(userId), currency);
}

/** Every account's balance (optionally one currency); the values always sum to zero per currency. */
export function trialBalance(
  txns: readonly LedgerTransaction[],
  currency?: string,
): Map<LedgerAccount, number> {
  const out = new Map<LedgerAccount, number>();
  for (const t of txns)
    for (const e of t.entries)
      if (!currency || e.currency === currency)
        out.set(e.account, (out.get(e.account) ?? 0) + e.amountMinor);
  return out;
}

// --- standard postings ------------------------------------------------------------------
// Each returns the entries only; the caller wraps them with id/at/ref via postTransaction.

export const invoiceIssuedEntries = (
  payerUserId: string,
  net: number,
  tax: number,
  currency: string,
): LedgerEntry[] => [
  { account: receivableAccount(payerUserId), amountMinor: net + tax, currency },
  { account: "revenue", amountMinor: -net, currency },
  { account: "vat", amountMinor: -tax, currency },
];

export const cardPaymentEntries = (
  payerUserId: string,
  amount: number,
  currency: string,
): LedgerEntry[] => [
  { account: "cash", amountMinor: amount, currency },
  { account: receivableAccount(payerUserId), amountMinor: -amount, currency },
];

/**
 * Academorix Pay's application fee on a card payment of `amountMinor` taken on an academy's
 * connected account (direct charge `application_fee_amount`; Stripe's own fee is the academy's, on
 * top). `bps` is the academy's plan rate (`payFeeBpsFor`, academy-plans.ts); rounded half up,
 * never above the payment.
 */
export function academorixPayFee(amountMinor: number, bps: number, currency?: string): number {
  assertMinor(amountMinor);
  const fee = Math.min(amountMinor, Math.floor((amountMinor * bps + 5_000) / 10_000));
  // KWD / BHD / OMR: the application fee must end in 0 too (never above the payment).
  const step = providerStepMinor(currency);
  return Math.min(amountMinor, roundToStepMinor(fee, step));
}

/**
 * The part of an application fee Stripe gives back with a refund made with
 * `refund_application_fee`: all of it on a full refund, else the proportional part (rounded down).
 * shortcut: each partial refund rounds on its own, so several partials may differ from Stripe's
 * proportional figure by a minor unit; read `application_fee.refunded` if that ever matters.
 */
export function refundedApplicationFee(
  feeMinor: number,
  chargeMinor: number,
  refundMinor: number,
): number {
  assertMinor(feeMinor);
  assertMinor(chargeMinor);
  assertMinor(refundMinor);
  if (feeMinor === 0 || chargeMinor === 0) return 0;
  if (refundMinor >= chargeMinor) return feeMinor;
  return Math.floor((feeMinor * refundMinor) / chargeMinor);
}

/**
 * The fee Academorix kept from a direct charge: Dr platform_fees, Cr the Stripe balance (a
 * negative fee books a fee refunded with a card refund).
 */
export const platformFeeEntries = (fee: number, currency: string): LedgerEntry[] => [
  { account: "platform_fees", amountMinor: fee, currency },
  { account: "cash", amountMinor: -fee, currency },
];

/** Stripe's processing fee on a direct charge, taken from the academy's balance. */
export const processingFeeEntries = (fee: number, currency: string): LedgerEntry[] => [
  { account: "processing_fees", amountMinor: fee, currency },
  { account: "cash", amountMinor: -fee, currency },
];

/** Stripe paid the balance out to the academy's bank (`reversed`: the payout failed / came back). */
export const payoutEntries = (
  amount: number,
  currency: string,
  reversed = false,
): LedgerEntry[] => [
  { account: "bank", amountMinor: reversed ? -amount : amount, currency },
  { account: "cash", amountMinor: reversed ? amount : -amount, currency },
];

export type DeskPaymentMethod = "cash" | "card_terminal";

/** Paid in person at reception: Dr cash drawer / terminal clearing, Cr the payer's receivable. */
export const deskPaymentEntries = (
  payerUserId: string,
  amount: number,
  currency: string,
  method: DeskPaymentMethod,
): LedgerEntry[] => [
  { account: method === "cash" ? "cash_desk" : "terminal_clearing", amountMinor: amount, currency },
  { account: receivableAccount(payerUserId), amountMinor: -amount, currency },
];

/**
 * How staff record an invoice paid outside the card rail — the pilot's pay-by-transfer / cash
 * fallback (owner decision 2026-09-30). Posted as a `desk_payment` transaction.
 */
export type ManualPaymentMethod = "transfer" | "cash";

export const MANUAL_PAYMENT_METHODS: readonly ManualPaymentMethod[] = ["transfer", "cash"];

/** Paid by bank transfer (Dr bank) or cash (Dr the cash drawer), Cr the payer's receivable. */
export const manualPaymentEntries = (
  payerUserId: string,
  amount: number,
  currency: string,
  method: ManualPaymentMethod,
): LedgerEntry[] => [
  { account: method === "transfer" ? "bank" : "cash_desk", amountMinor: amount, currency },
  { account: receivableAccount(payerUserId), amountMinor: -amount, currency },
];

/**
 * A card payment that cannot be applied to its invoice (already paid, void, more than is due):
 * the money is in the academy's Stripe balance, so it is booked as wallet credit owed to the payer
 * (Dr cash, Cr wallet) until staff refund it or the family uses it.
 */
export const unappliedCardPaymentEntries = (
  payerUserId: string,
  amount: number,
  currency: string,
): LedgerEntry[] => [
  { account: "cash", amountMinor: amount, currency },
  { account: walletAccount(payerUserId), amountMinor: -amount, currency },
];

/**
 * Void an unpaid invoice: the exact reverse of `invoiceIssuedEntries` (posted as an
 * `invoice_issued` transaction with the opposite signs — history is never edited).
 */
export const invoiceVoidEntries = (
  payerUserId: string,
  net: number,
  tax: number,
  currency: string,
): LedgerEntry[] =>
  invoiceIssuedEntries(payerUserId, net, tax, currency).map((e) => ({
    ...e,
    amountMinor: -e.amountMinor,
  }));

/** Why an invoice can't be voided (null = it can): only an unpaid, open invoice. */
export function invoiceVoidBlocker(status: string, paidMinor: number): string | null {
  if (status === "void") return "This invoice is already void";
  if (status === "draft") return null;
  if (status === "paid") return "This invoice is paid — refund it instead";
  if (!["issued", "overdue", "partially_paid"].includes(status))
    return "Only an open invoice can be voided";
  if (paidMinor > 0)
    return "Payments were taken on this invoice — refund them first, or credit its unpaid balance";
  return null;
}

/**
 * A refund the academy pays out by hand (cash, bank transfer, card terminal): the credit note's
 * net + VAT are owed to the payer (Dr refunds, Dr vat, Cr refunds_payable) until staff record the
 * payout. No money has moved yet.
 */
export const refundToPayoutEntries = (
  net: number,
  tax: number,
  currency: string,
): LedgerEntry[] => [
  { account: "refunds", amountMinor: net, currency },
  { account: "vat", amountMinor: tax, currency },
  { account: "refunds_payable", amountMinor: -(net + tax), currency },
];

/** Staff paid the refund out: the liability is cleared against the till, the bank or the terminal. */
export const refundPaidOutEntries = (
  amount: number,
  currency: string,
  from: "cash_desk" | "bank" | "terminal_clearing",
): LedgerEntry[] => [
  { account: "refunds_payable", amountMinor: amount, currency },
  { account: from, amountMinor: -amount, currency },
];

/**
 * Reverse a payment recorded in error (cash / transfer / terminal): the exact opposite of
 * `manualPaymentEntries` / `deskPaymentEntries`, so the invoice owes the amount again.
 */
export const paymentReversalEntries = (
  payerUserId: string,
  amount: number,
  currency: string,
  from: "cash_desk" | "bank" | "terminal_clearing",
): LedgerEntry[] => [
  { account: receivableAccount(payerUserId), amountMinor: amount, currency },
  { account: from, amountMinor: -amount, currency },
];

/** A card dispute took `amount` from the Stripe balance (`reinstated`: it was returned on a win). */
export const disputeFundsEntries = (
  amount: number,
  currency: string,
  reinstated = false,
): LedgerEntry[] => [
  { account: "disputes", amountMinor: reinstated ? -amount : amount, currency },
  { account: "cash", amountMinor: reinstated ? amount : -amount, currency },
];

export const walletPaymentEntries = (
  payerUserId: string,
  amount: number,
  currency: string,
): LedgerEntry[] => [
  { account: walletAccount(payerUserId), amountMinor: amount, currency },
  { account: receivableAccount(payerUserId), amountMinor: -amount, currency },
];

/** Refund `net + tax` (the credit note's split) out to the card or into the wallet. */
export const refundEntries = (
  payerUserId: string,
  net: number,
  tax: number,
  currency: string,
  destination: "card" | "wallet",
): LedgerEntry[] => [
  { account: "refunds", amountMinor: net, currency },
  { account: "vat", amountMinor: tax, currency },
  {
    account: destination === "card" ? "cash" : walletAccount(payerUserId),
    amountMinor: -(net + tax),
    currency,
  },
];

/** Credit given away (make-up session, promo): an expense against the wallet. */
export const creditGrantEntries = (
  payerUserId: string,
  amount: number,
  currency: string,
  from: "promotions" | "adjustments" | "opening_balances",
): LedgerEntry[] => [
  { account: from, amountMinor: amount, currency },
  { account: walletAccount(payerUserId), amountMinor: -amount, currency },
];

export const creditExpiryEntries = (
  payerUserId: string,
  amount: number,
  currency: string,
): LedgerEntry[] => [
  { account: walletAccount(payerUserId), amountMinor: amount, currency },
  { account: "breakage", amountMinor: -amount, currency },
];

// --- deferred revenue (spec 058 E.17) ----------------------------------------------------------

/** A pack sale: the net price leaves earned revenue and waits as a liability until sessions are used. */
export const deferRevenueEntries = (amount: number, currency: string): LedgerEntry[] => [
  { account: "revenue", amountMinor: amount, currency },
  { account: "deferred_revenue", amountMinor: -amount, currency },
];

/** Sessions used (consumed or forfeited): the liability becomes earned revenue again. */
export const recogniseRevenueEntries = (amount: number, currency: string): LedgerEntry[] => [
  { account: "deferred_revenue", amountMinor: amount, currency },
  { account: "revenue", amountMinor: -amount, currency },
];

/** A correction undoes a recognition: back to the liability. */
export const reverseRecognitionEntries = (amount: number, currency: string): LedgerEntry[] => [
  { account: "revenue", amountMinor: amount, currency },
  { account: "deferred_revenue", amountMinor: -amount, currency },
];

/** Paid units that expired unused: the liability is released as breakage income. */
export const deferredBreakageEntries = (amount: number, currency: string): LedgerEntry[] => [
  { account: "deferred_revenue", amountMinor: amount, currency },
  { account: "breakage", amountMinor: -amount, currency },
];

/**
 * The slice of a lot's deferred amount for `units` more units used or expired. Whole units use
 * `floor(deferred × units / total)`; the last units of the lot take what is left, so the lot's
 * postings always sum to its deferred amount exactly (no rounding drift).
 */
export function deferredShare(lot: {
  totalUnits: number;
  deferredMinor: number;
  settledUnits: number;
  settledMinor: number;
  units: number;
}): number {
  if (!Number.isSafeInteger(lot.units) || lot.units <= 0)
    throw new LedgerError("Units must be a positive whole number");
  const after = lot.settledUnits + lot.units;
  if (after >= lot.totalUnits) return Math.max(0, lot.deferredMinor - lot.settledMinor);
  return Math.floor((lot.deferredMinor * lot.units) / lot.totalUnits);
}

// --- wallet credit grants -----------------------------------------------------------------

export type CreditSource = "refund" | "make_up" | "promo" | "manual_adjustment";

export const CREDIT_SOURCES: readonly CreditSource[] = [
  "refund",
  "make_up",
  "promo",
  "manual_adjustment",
];

/**
 * One lot of wallet credit. The amount lives in the ledger (the grant's own
 * transaction); this record carries what the ledger can't: where it came from, why,
 * and when it expires. What's left of it is derived from wallet-debit allocations.
 */
export interface CreditGrant {
  id: CreditGrantId;
  payerUserId: Id<"user">;
  source: CreditSource;
  amountMinor: number;
  currency: string;
  grantedAt: Iso;
  /** Last day the credit can be used; null = never expires. */
  expiresOn: IsoDate | null;
  reason: string;
  grantedBy: Id<"user"> | null;
}

export interface GrantRemaining extends CreditGrant {
  remainingMinor: number;
  expired: boolean;
}

/** Remaining amount per grant: its amount minus what wallet debits allocated to it. */
export function grantsRemaining(
  grants: readonly CreditGrant[],
  txns: readonly LedgerTransaction[],
  today: IsoDate,
): GrantRemaining[] {
  const used = new Map<string, number>();
  for (const t of txns)
    for (const a of t.allocations) used.set(a.grantId, (used.get(a.grantId) ?? 0) + a.amountMinor);
  return grants.map((g) => ({
    ...g,
    remainingMinor: g.amountMinor - (used.get(g.id) ?? 0),
    expired: g.expiresOn !== null && g.expiresOn < today,
  }));
}

/**
 * Plan which grants a wallet spend of `amount` consumes: soonest-expiring first
 * (never-expiring last), skipping expired lots. Throws when the usable credit is short.
 */
export function allocateCredit(
  grants: readonly GrantRemaining[],
  amount: number,
): GrantAllocation[] {
  assertMinor(amount);
  if (amount <= 0) throw new LedgerError("Credit to apply must be positive");
  const usable = grants
    .filter((g) => !g.expired && g.remainingMinor > 0)
    .sort(
      (a, b) =>
        (a.expiresOn ?? "9999-12-31").localeCompare(b.expiresOn ?? "9999-12-31") ||
        a.grantedAt.localeCompare(b.grantedAt),
    );
  const out: GrantAllocation[] = [];
  let left = amount;
  for (const g of usable) {
    if (left === 0) break;
    const take = Math.min(left, g.remainingMinor);
    out.push({ grantId: g.id, amountMinor: take });
    left -= take;
  }
  if (left > 0) throw new LedgerError("Not enough wallet credit");
  return out;
}

/** Usable (unexpired) wallet credit — what a payer can spend today. */
export function usableCredit(grants: readonly GrantRemaining[]): number {
  return grants.filter((g) => !g.expired).reduce((s, g) => s + Math.max(0, g.remainingMinor), 0);
}

/** Grants that have expired but still carry a remainder — each becomes a breakage posting. */
export function grantsToExpire(grants: readonly GrantRemaining[]): GrantRemaining[] {
  return grants.filter((g) => g.expired && g.remainingMinor > 0);
}

/** Manual adjustments need a reason; a debit can't take the wallet below zero. */
export function checkWalletAdjustment(input: {
  amountMinor: number;
  reason: string;
  balanceMinor: number;
  expiresOn?: IsoDate | null;
  today: IsoDate;
}): string | null {
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor === 0)
    return "Enter a non-zero amount in whole minor units";
  if (input.reason.trim().length < 5)
    return "Give a reason (at least 5 characters) — it goes in the audit log";
  if (input.amountMinor < 0 && input.balanceMinor + input.amountMinor < 0)
    return "A debit can't take the wallet below zero";
  if (input.amountMinor < 0 && input.expiresOn) return "Only credits can carry an expiry";
  if (input.expiresOn && !isIsoDate(input.expiresOn))
    return "The expiry must be a date (YYYY-MM-DD)";
  if (input.expiresOn && input.expiresOn < input.today) return "The expiry date is in the past";
  return null;
}

// --- parsing a ledger row read over the wire -------------------------------------------------

const SYSTEM_ACCOUNTS: readonly SystemAccount[] = [
  "cash",
  "revenue",
  "refunds",
  "vat",
  "promotions",
  "adjustments",
  "breakage",
  "deferred_revenue",
  "opening_balances",
  "vat_input",
  "payroll_expense",
  "payroll_withholdings",
  "bank",
  "cash_desk",
  "terminal_clearing",
  "platform_fees",
  "processing_fees",
  "refunds_payable",
  "disputes",
];
const PARTY_ACCOUNT = /^(wallet|receivable|expense|payable|wages_payable):.+$/;
const TXN_KINDS: readonly LedgerTxnKind[] = [
  "invoice_issued",
  "card_payment",
  "wallet_payment",
  "refund_to_card",
  "refund_to_wallet",
  "credit_grant",
  "wallet_adjustment",
  "credit_expiry",
  "expense_accrued",
  "expense_paid",
  "payroll_accrued",
  "payroll_paid",
  "desk_payment",
  "platform_fee",
  "processing_fee",
  "payout",
  "payout_reversed",
  "revenue_deferred",
  "revenue_recognised",
  "revenue_reversed",
  "deferred_breakage",
  "refund_to_payout",
  "refund_paid_out",
  "payment_reversal",
  "invoice_credit",
  "dispute_funds",
];

/** A ledger account code, or null when the string isn't one. */
export function ledgerAccountOf(code: string): LedgerAccount | null {
  const sys = SYSTEM_ACCOUNTS.find((a) => a === code);
  if (sys) return sys;
  if (!PARTY_ACCOUNT.test(code)) return null;
  const [kind, party] = [code.slice(0, code.indexOf(":")), code.slice(code.indexOf(":") + 1)];
  switch (kind) {
    case "wallet":
      return `wallet:${party}`;
    case "receivable":
      return `receivable:${party}`;
    case "expense":
      return `expense:${party}`;
    case "payable":
      return `payable:${party}`;
    case "wages_payable":
      return `wages_payable:${party}`;
    default:
      return null;
  }
}

/** The fields a stored ledger transaction carries over the wire (commerce's LedgerTxnRow). */
export interface LedgerTransactionRow {
  id: string;
  kind: string;
  memo: string;
  at: string;
  invoiceId: string | null;
  orderId: string | null;
  refundId: string | null;
  grantId: string | null;
  expenseId: string | null;
  payRunId: string | null;
  costCentre: string | null;
  actorUserId: string | null;
  entries: readonly { account: string; amountMinor: number; currency: string }[];
  allocations: readonly { grantId: string; amountMinor: number }[];
}

/**
 * A wire row as a `LedgerTransaction`, validated: an unknown kind, account or id prefix is a
 * `LedgerError` (a row that isn't ours never gets summed into a report).
 */
export function ledgerTransactionOf(r: LedgerTransactionRow): LedgerTransaction {
  const kind = TXN_KINDS.find((k) => k === r.kind);
  if (!kind) throw new LedgerError(`unknown ledger transaction kind "${r.kind}"`);
  if (!r.id.startsWith("ltx_")) throw new LedgerError(`not a ledger transaction id: ${r.id}`);
  const id: LedgerTxnId = `ltx_${r.id.slice(4)}`;
  const grantId = (g: string): CreditGrantId => {
    if (!g.startsWith("wcg_")) throw new LedgerError(`not a credit grant id: ${g}`);
    return `wcg_${g.slice(4)}`;
  };
  const ref = {
    ...(r.invoiceId ? { invoiceId: r.invoiceId } : {}),
    ...(r.orderId ? { orderId: r.orderId } : {}),
    ...(r.refundId ? { refundId: r.refundId } : {}),
    ...(r.grantId ? { grantId: grantId(r.grantId) } : {}),
    ...(r.expenseId ? { expenseId: r.expenseId } : {}),
    ...(r.payRunId ? { payRunId: r.payRunId } : {}),
  };
  return {
    id,
    at: r.at,
    kind,
    memo: r.memo,
    entries: r.entries.map((e) => {
      const account = ledgerAccountOf(e.account);
      if (!account) throw new LedgerError(`unknown ledger account "${e.account}"`);
      return { account, amountMinor: e.amountMinor, currency: e.currency };
    }),
    ref: Object.keys(ref).length ? ref : null,
    costCentre: r.costCentre,
    allocations: r.allocations.map((x) => ({
      grantId: grantId(x.grantId),
      amountMinor: x.amountMinor,
    })),
    actorUserId: r.actorUserId,
  };
}
