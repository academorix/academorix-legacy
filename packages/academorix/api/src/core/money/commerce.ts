import type {
  Cadence,
  DeskPaymentMethod,
  ImportJobFields,
  BusinessEntity,
  CardSetupResult,
  CaseCategory,
  CaseId,
  CaseNote,
  CaseOutcome,
  CasePriority,
  CaseSla,
  CaseStatus,
  CreditGrant,
  CreditNote,
  CreditSource,
  Discount,
  DiscountId,
  Dispute,
  DisputeDeadline,
  DisputeId,
  DunningPolicy,
  DunningState,
  EvidenceKind,
  FreezePolicy,
  Id,
  Invoice,
  Iso,
  IsoDate,
  LedgerAccount,
  LedgerTxnKind,
  ManualPaymentMethod,
  Membership,
  MembershipPlan,
  Money,
  Order,
  OrderId,
  OrderKind,
  OrderLineId,
  OrderStatus,
  OrderTimelineStep,
  PaymentPlan,
  PaymentPlanId,
  Product,
  ProductId,
  Refund,
  RefundDestination,
  RefundId,
  RefundReason,
  ResolutionCase,
  ReturnId,
  ReturnReason,
  ReturnRequest,
  ReturnResolution,
  ReturnStatus,
  SavedPaymentMethod,
  SiblingRule,
  TaxRegime,
  ZatcaAddress,
  ZatcaInvoiceData,
} from "@academorix/domain";

import type { AdminInvoiceRow } from "../client";
import type { Idempotent } from "../idempotency";

/*
 * Commerce — the API surface (`academorix/revenue` + `platform/payments` later): wallet
 * and saved cards, orders, refunds, returns, disputes, resolution cases, discounts,
 * payment plans, dunning and tax settings. Money is integer minor units everywhere.
 * Tenant, payer and actor come from the session — never from the request.
 *
 * Families see their own household (they're the payer or a guardian of the child);
 * console staff are gated per operation by `COMMERCE_PERMISSIONS` from the domain, and
 * every read carries a `can` block so screens hide what the server would refuse.
 */

// --- shared read models -----------------------------------------------------------------------

export interface PayerRef {
  userId: Id<"user">;
  name: string;
  email: string;
}

export interface WalletHistoryRow {
  id: string;
  at: Iso;
  kind: LedgerTxnKind;
  description: string;
  /** Signed: + credit into the wallet, − spent / expired / debited. */
  amount: Money;
  balanceAfter: Money;
  source: CreditSource | null;
  expiresOn: IsoDate | null;
}

export interface WalletGrantView extends CreditGrant {
  remainingMinor: number;
  expired: boolean;
  /** Expires within 30 days. */
  expiringSoon: boolean;
}

export interface WalletView {
  /** Derived from the ledger. */
  balance: Money;
  /** Unexpired credit — what can be spent today. */
  usable: Money;
  grants: readonly WalletGrantView[];
  history: readonly WalletHistoryRow[];
}

/** Spec 058 E.23: one lot of session units (allowance, pack, make-up …) and its derived balance. */
export interface EntitlementLot {
  id: string;
  source: "allowance" | "pack" | "make_up" | "carryover" | "trial" | "adjustment" | "exception";
  units: number;
  available: number;
  /** What can be spent today: `available` while the lot is in date, else 0 (the server's answer). */
  spendable: number;
  reserved: number;
  consumed: number;
  forfeited: number;
  expired: number;
  validFrom: IsoDate;
  /** Last usable day (inclusive); null = never expires. */
  expiresOn: IsoDate | null;
  cycleStart: IsoDate | null;
  cycleEnd: IsoDate | null;
  isExpired: boolean;
  /** Units left and expiring within 7 days. */
  expiringSoon: boolean;
}

/** A booking holding units (or a PAYG amount) until attendance or cancellation. */
export interface EntitlementReservation {
  bookingId: Id<"sessionBooking">;
  sessionId: Id<"event">;
  status: "held" | "reserved";
  source: EntitlementLot["source"] | "payg";
  units: number;
  amount: Money | null;
  /** Cancel before this to get the units back; after it the late-cancel rule applies. */
  cancelDeadline: Iso;
  /** Spec 058 E.24: what a cancel after the deadline does under the policy locked on the booking. */
  lateCancel: "release" | "forfeit";
}

export interface EntitlementHistoryRow {
  id: string;
  kind:
    | "grant"
    | "reserve"
    | "release"
    | "consume"
    | "consume_direct"
    | "forfeit"
    | "expire"
    | "reverse"
    | "adjust"
    | "exception";
  at: Iso;
  /** Units moved (≥ 0; the kind says which way). */
  units: number;
  /** Signed change to what's available. */
  availableChange: number;
  bookingId: Id<"sessionBooking"> | null;
  sessionId: Id<"event"> | null;
}

/** One child's session units, as the payer sees them (`GET /commerce/entitlements`). */
export interface ChildEntitlements {
  athleteId: Id<"athlete">;
  athleteName: string;
  thisCycle: {
    included: number;
    used: number;
    reserved: number;
    available: number;
    cycleEnd: IsoDate | null;
  } | null;
  available: number;
  reserved: number;
  lots: readonly EntitlementLot[];
  reservations: readonly EntitlementReservation[];
  history: readonly EntitlementHistoryRow[];
}

export interface OrderRow {
  id: OrderId;
  number: string;
  status: OrderStatus;
  kinds: readonly OrderKind[];
  summary: string;
  total: Money;
  refunded: Money;
  createdAt: Iso;
  payer: PayerRef;
  athleteNames: readonly string[];
}

export interface OrderLineView {
  id: OrderLineId;
  kind: OrderKind;
  description: string;
  variant: string | null;
  athleteName: string | null;
  quantity: number;
  unit: Money;
  discount: Money;
  net: Money;
  tax: Money;
  total: Money;
  /** Kit: last return day, and why a return can't be requested (null = it can). */
  returnWindowEndsOn: IsoDate | null;
  returnBlocker: string | null;
}

export interface OrderView extends Omit<Order, "lines"> {
  lines: readonly OrderLineView[];
  payer: PayerRef;
  timeline: readonly OrderTimelineStep[];
  invoice: Pick<Invoice, "id" | "number" | "status" | "amountDue" | "dueOn"> | null;
  refunds: readonly RefundView[];
  returns: readonly ReturnView[];
  cases: readonly Pick<ResolutionCase, "id" | "number" | "status" | "subject">[];
  issuer: IssuerView | null;
  /** Still refundable (paid − refunds that aren't rejected). */
  refundable: Money;
  /**
   * Only on the answer to `recordDeskPayment`: what the till recorded for THIS desk payment, cash
   * rounding included (integer minor units). The desk receipt shows it and nothing else; the order's
   * `paidAtDesk` is the invoice's cumulative desk credit and leaves the rounding out.
   */
  deskTaken?: Money;
  can: {
    pay: boolean;
    requestRefund: boolean;
    requestReturn: boolean;
    openCase: boolean;
    /** Console: manual transitions this user may trigger now. */
    transitions: readonly OrderStatus[];
    issueRefund: boolean;
    /** Console: settle the invoice at reception (cash / card terminal) — `payments.record_desk`. */
    takePayment: boolean;
  };
  /** Cash to collect at the desk (amount due rounded to the branch's cash step); only with `can.takePayment`. */
  cashDue?: Money;
}

export interface IssuerView {
  entityId: string;
  legalName: string;
  country: string;
  regime: TaxRegime;
  vatNumberMasked: string;
  inheritedFrom: string | null;
  missing: readonly string[];
}

export interface RefundView extends Refund {
  orderNumber: string | null;
  invoiceNumber: string | null;
  payer: PayerRef;
  requestedByName: string;
  decidedByName: string | null;
  creditNote: CreditNote | null;
  /** A failed card refund's debit note — reverses `creditNote` for the tax record. */
  debitNoteId: string | null;
  debitNote: DebitNoteView | null;
  /** How staff settled a failed card refund; null while it waits (or for any other refund). */
  resolution: "reissued_to_wallet" | "closed" | null;
  /** `reissued_to_wallet`: the wallet refund made instead. */
  reissuedRefundId: string | null;
  /** True when the amount is over the approval threshold. */
  overThreshold: boolean;
  can: { decide: boolean; blocker: string | null };
  /**
   * Cash / bank transfer / card terminal refunds are paid out by the academy by hand: `pending`
   * means no money has moved yet (do not tell the family it is refunded); `paid` records who and
   * when. Null for card and wallet refunds.
   */
  payout: RefundPayout | null;
}

export interface RefundPayout {
  status: "pending" | "paid";
  paidOutBy: string | null;
  paidOutAt: Iso | null;
  reference: string | null;
}

export interface DebitNoteView {
  id: string;
  number: string;
  creditNoteId: string;
  issuedOn: string;
  reason: string;
  net: Money;
  tax: Money;
  total: Money;
  /** ZATCA Phase 1 QR (base64 TLV) for a KSA issuer; null elsewhere. */
  qr: string | null;
}

export interface ReturnView extends ReturnRequest {
  orderNumber: string;
  payer: PayerRef;
  nextStatuses: readonly ReturnStatus[];
}

export interface DisputeView extends Dispute {
  orderNumber: string | null;
  invoiceNumber: string | null;
  payer: PayerRef;
  deadline: DisputeDeadline;
  recommendedEvidence: readonly EvidenceKind[];
  submitBlocker: string | null;
}

export interface CaseView extends Omit<ResolutionCase, "notes"> {
  payer: PayerRef;
  athleteName: string | null;
  orderNumber: string | null;
  assigneeName: string | null;
  /** Internal notes are stripped for families. */
  notes: readonly (CaseNote & {
    byName: string;
    /** Files on the note (`commerce_attachment`); open with `useFileDownloadUrl`. */
    fileIds: readonly string[];
  })[];
  sla: CaseSla;
  nextStatuses: readonly CaseStatus[];
}

export interface PaymentQuote {
  amountDue: Money;
  /** Unexpired wallet credit the payer can put towards this. */
  walletUsable: Money;
  /** min(walletUsable, amountDue). */
  maxFromWallet: Money;
  methods: readonly SavedPaymentMethod[];
  defaultMethodId: string | null;
}

export interface PaymentResult {
  invoice: Invoice;
  order: OrderRow | null;
  fromWallet: Money;
  byCard: Money;
  walletBalance: Money;
  /**
   * The card part when no saved card was charged: a Stripe PaymentIntent the device's payment
   * sheet confirms with `clientSecret`; the signed webhook settles the invoice. Null otherwise.
   */
  paymentIntent?: {
    id: string;
    providerRef: string;
    clientSecret: string | null;
    status: string;
    /**
     * The academy's Stripe account the intent was created ON (direct charge); the device's SDK
     * confirms with it. Null: the platform account. Optional for older backends.
     */
    stripeAccountId?: string | null;
  } | null;
}

/**
 * A SetupIntent for the device's card sheet (`createCardSetup`). The sheet confirms it with
 * Stripe directly (the card number never reaches us); the webhook then saves the card.
 * `provider: "fake"` on a local backend without a Stripe key.
 */
/** A hosted invoice pay link (the URL carries its one-time token; never stored server-side). */
/**
 * One of an order's payer's saved cards as the desk sees it (ACA-2442): brand, last 4 and expiry
 * only. `blocked` says why it can't be charged now (null: it can).
 */
export interface DeskSavedCard {
  id: string;
  brand: string;
  last4: string | null;
  expMonth: number | null;
  expYear: number | null;
  isDefault: boolean;
  blocked: "expired" | "saved_elsewhere" | "card_payments_off" | null;
}

export interface DeskSavedCards {
  orderId: string;
  amountDue: Money;
  cards: readonly DeskSavedCard[];
  /** Why no card can be charged for this order at all (null: pick one). */
  blocker: string | null;
}

/**
 * Why the desk cannot take a card-present payment (Stripe Terminal, ACA-2792 wave h5), the first that applies: the
 * academy's Ops switch is off; it has no Stripe account; Stripe does not offer Terminal in that account's country
 * (the UAE and Qatar today); the account does not take card payments yet; no reader location is set on it.
 */
export type TerminalBlocker =
  | "switch_off"
  | "no_account"
  | "not_offered"
  | "account_inactive"
  | "no_location";

/** The card terminal's Stripe location on the academy's account: ids and the desk's name only. */
export interface TerminalLocation {
  /** Stripe's location id (`tml_…`) the staff app's SDK connects a reader at. */
  id: string;
  displayName: string;
  /** ISO 3166 alpha-2. */
  country: string;
}

/** The academy's card terminal as the desk and the payment settings see it (the server's answer; never recomputed). */
export interface TerminalStatus {
  /** True only when `blocker` is null. */
  ready: boolean;
  blocker: TerminalBlocker | null;
  /** The academy's Ops switch `peripherals.cardTerminal`. */
  academySwitch: boolean;
  /** Stripe offers Terminal in the academy's Stripe account country. */
  offered: boolean;
  /** When the country list was checked against Stripe's documents (ISO date). */
  offeredCheckedOn: string;
  accountCountry: string | null;
  accountActive: boolean;
  location: TerminalLocation | null;
}

/** The desk's address for its Stripe Terminal location (never a person's address). */
export interface TerminalLocationAddress {
  line1: string;
  line2: string | null;
  city: string;
  state: string | null;
  postalCode: string | null;
  /** ISO 3166 alpha-2; must be the academy's Stripe account country. */
  country: string;
}

/** A connection token for the staff app's Stripe Terminal SDK: handed to the SDK once, never kept. */
export interface TerminalConnectionToken {
  secret: string;
  locationId: string;
}

/**
 * A card-present payment started at the desk: the staff app's Stripe Terminal SDK collects and confirms it on the
 * reader with `clientSecret`; the card never reaches us and the invoice settles when the provider confirms.
 */
export interface TerminalPayment {
  intentId: string;
  clientSecret: string;
  amount: Money;
  status: string;
}

/** A card-on-file charge started at the desk: the invoice is marked paid when the provider confirms. */
export interface DeskCardCharge {
  amount: Money;
  /** `succeeded` or `processing`. */
  status: string;
  brand: string;
  last4: string | null;
}

export interface PayLink {
  url: string;
  expiresAt: string;
  tokenHint: string;
}

/** A pay link the payer minted for their own invoice (returned once, never stored). */
export interface PayerPayLink {
  url: string;
  expiresAt: string;
}

export interface CardSetupIntent {
  provider: "stripe" | "fake";
  setupIntentRef: string;
  clientSecret: string;
  customerRef: string;
  /** The Stripe account the SetupIntent (and the saved card) lives ON; null: the platform. */
  stripeAccountId?: string | null;
}

/** The academy's Stripe Connect account (onboarding skeleton; test mode until approved). */
export interface ConnectStatus {
  connected: boolean;
  /** `acct_…` masked to its last 4. */
  accountRef: string | null;
  country: string | null;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  detailsSubmitted: boolean;
  /** Stripe requirement keys still due (e.g. `external_account`). */
  currentlyDue: readonly string[];
  state: "not_started" | "onboarding" | "restricted" | "active";
  /** Capabilities paused or at risk (submitted but not enabled, or details due again). */
  paused: boolean;
  updatedAt: Iso | null;
  /**
   * False when the academy's country has no Stripe Connect yet: hide "Connect Stripe" and say
   * cash / bank transfer recording still works. Absent on older servers (= available).
   */
  cardsAvailable?: boolean;
  /** Countries where Connect is offered (ISO alpha-2). */
  connectCountries?: readonly string[];
  /**
   * The payout bank account: last 4 and bank name, read from Stripe for this response only (never
   * stored). Null: not connected, no bank yet, or Stripe not read. Shown to `finance.manage` only.
   */
  payoutBank?: { last4: string; bankName: string | null } | null;
  /** The payout schedule, read only (changed on Stripe). Null as for `payoutBank`. */
  payoutSchedule?: PayoutSchedule | null;
  /** One payout bank per currency (last 4 and bank name), read as `payoutBank`; empty otherwise. */
  payoutBanks: readonly PayoutBank[];
  /**
   * Why `payoutBank` is what it is (CN-17), so a failed read never reads as "no bank":
   * `read` Stripe answered (a null bank then really means none is attached), `failed` Stripe
   * could not be read, `withheld` the caller may not see it (no second factor, or a support
   * session), `not_read` this response does not read it (or the academy is not connected).
   */
  payoutRead: PayoutRead;
}

/** Why a status carries the payout bank it does (CN-17). */
export type PayoutRead = "read" | "failed" | "withheld" | "not_read";

/** One payout bank of the connected account, per currency. */
export interface PayoutBank {
  /** ISO 4217, lower case as Stripe sends it. */
  currency: string;
  last4: string;
  bankName: string | null;
}

/** The connected account's payout schedule from Stripe. */
export interface PayoutSchedule {
  interval: "manual" | "daily" | "weekly" | "monthly";
  /** Working days between a payment and its payout; null when manual. */
  delayDays: number | null;
  /** `monday` … `friday`, for a weekly schedule. */
  weeklyAnchor: string | null;
  /** 1 to 31, for a monthly schedule. */
  monthlyAnchor: number | null;
}

/** Stripe's payout failure reason as a fixed set the console words; a new Stripe code is `other`. */
export type PayoutFailureCode =
  | "account_closed"
  | "account_frozen"
  | "bank_account_restricted"
  | "bank_ownership_changed"
  | "could_not_process"
  | "debit_not_authorized"
  | "declined"
  | "incorrect_account_holder_address"
  | "incorrect_account_holder_name"
  | "incorrect_account_holder_tax_id"
  | "insufficient_funds"
  | "invalid_account_number"
  | "invalid_currency"
  | "no_account"
  | "unsupported_card"
  | "other";

/** `GET /commerce/admin/vat-status` — the academy's VAT answer and the two reminders (finance.manage). */
export interface EntityVatStatus {
  entityId: string | null;
  vatStatus: "unconfirmed" | "not_registered" | "registered";
  /** `registered`: VAT applies to invoices issued on or after this day; null = always. */
  vatEffectiveFrom: IsoDate | null;
  /** Show "Confirm your VAT status" while true. */
  vatStatusNeedsConfirming: boolean;
  /** Not registered and invoicing is near the country's threshold: a gentle notice, no conclusion. */
  vatThresholdNear: boolean;
  threshold: { amountMinor: number; currency: string } | null;
  invoicedLast12Months: { amountMinor: number; currency: string } | null;
  /** The newest invoice issued through the entity (YYYY-MM-DD), or null. */
  lastInvoiceIssuedOn: IsoDate | null;
}

export type FinanceAlertKind =
  | "unmatched_payment"
  | "overpayment_credited"
  | "reconciliation_drift"
  | "dispute_funds"
  | "refund_payout_due"
  | "issuing_blocked"
  /** A cancelled part-paid pay-as-you-go invoice on a ZATCA issuer: credit its balance with a refund. */
  | "payg_balance_open"
  /** A walk-in visitor's cancelled pay-as-you-go session: approve the held refund and pay them back. */
  | "walk_in_refund_due"
  /** A card payment in another currency than its invoice's: not applied; refund or book it by hand. */
  | "currency_mismatch";

/** A money fact staff must see (finance.manage): ids, integer minor units and one sentence. */
export interface FinanceAlert {
  id: string;
  kind: FinanceAlertKind;
  providerRef: string | null;
  invoiceId: string | null;
  payerUserId: string | null;
  amountMinor: number | null;
  currency: string | null;
  detail: string;
  createdAt: Iso;
  resolvedAt: Iso | null;
  resolution: string | null;
}

/** A cash / transfer / terminal payment staff recorded on an invoice (reversible once). */
export interface InvoicePayment {
  /** ltx_… */
  id: string;
  at: Iso;
  method: "cash" | "bank_transfer" | "card_terminal" | "other";
  amount: Money;
  memo: string;
  recordedBy: string | null;
  reversed: boolean;
}

/** The accountant's CSV (invoices and credit notes in a period), built on the server. */
export interface TaxDocumentsExport {
  filename: string;
  contentType: string;
  content: string;
  rows: number;
}

export interface ConnectPayout {
  id: string;
  amount: Money;
  status: string;
  arrivalDate: IsoDate;
  createdAt: Iso;
  /** Why a failed payout failed; null when it did not fail. Absent on older servers. */
  failureCode?: PayoutFailureCode | null;
  /**
   * The payout bank for this payout's own currency (last 4, bank name; CN-17), read with the list
   * for this response only. Null when Stripe holds no bank in that currency or the bank read
   * failed (`status.payoutRead` tells which).
   */
  bank: { last4: string; bankName: string | null } | null;
  /**
   * The bank's own reference for the payout (Stripe's trace id), only where the bank returned
   * one; null while pending or where the bank gives none. Absent on older servers.
   */
  bankReference?: string | null;
}

/** This month's (UTC) statement for one currency, from the ledger; minor units. */
export interface MerchantStatement {
  /** First day of the month, `YYYY-MM-DD`. */
  periodStart: IsoDate;
  /** First day of the next month: the period is `[start, end)`. */
  periodEnd: IsoDate;
  /** Carried over from before the month. */
  openingMinor: number;
  collectedMinor: number;
  feesMinor: number;
  stripeFeesMinor: number;
  refundedMinor: number;
  /** Open disputes now. */
  heldMinor: number;
  paidOutMinor: number;
  /** Dispute funds, reversals and other movements. */
  otherMinor: number;
  /** opening + collected − fees − Stripe fees − refunded − paid out + other. */
  closingMinor: number;
}

/** `ok`; `unavailable`: a Stripe read failed (Stripe figures are null); `not_connected`. */
export type StripeReadState = "ok" | "unavailable" | "not_connected";

/** Academorix Pay merchant wallet (D6): the academy's Stripe balance derived from the ledger. */
export interface MerchantBalance {
  currency: string;
  /** Net: collected − Academorix's fee − Stripe's fee − refunds − payouts. */
  balanceMinor: number;
  /** Gross card payments. */
  collectedMinor: number;
  /** Academorix Pay's fee (1.5 %), net of fees given back with refunds. */
  feesMinor: number;
  /** Stripe's processing fees — the academy is the seller and pays them. */
  stripeFeesMinor: number;
  refundedMinor: number;
  paidOutMinor: number;
  /** Last daily Stripe ↔ ledger reconciliation for this currency (null / absent: never). */
  lastReconciledAt?: Iso | null;
  /** Stripe's balance minus the ledger's at that run; 0 = reconciled. */
  driftMinor?: number | null;
  /** Stripe's balance that can be paid out now; null: Stripe not read. Absent on older servers. */
  availableMinor?: number | null;
  /** Stripe's pending balance, on the way to the bank; null: Stripe not read. */
  onTheWayMinor?: number | null;
  /** Open card disputes summed (needs response or under review). */
  heldMinor?: number;
  /** The earliest payout not yet paid; null: none, or Stripe not read. */
  nextPayout?: { amountMinor: number; arrivalDate: IsoDate; status: string } | null;
  statement?: MerchantStatement;
}

/** Finance › Invoices: a one-off charge (tax is added by the branch's regime). */
export interface IssueInvoiceInput {
  athleteId: Id<"athlete">;
  /** Default: the athlete's membership payer, else the payer named at registration. */
  payerUserId?: Id<"user"> | null;
  description: string;
  /** Before tax, minor units. */
  amountMinor: number;
  dueOn: IsoDate;
  notes?: string | null;
}

/** One row of an opening-balances file (2.29), as the server checked it. */
export interface OpeningBalanceRow {
  line: number;
  raw: Readonly<Record<string, string>>;
  athleteId: Id<"athlete"> | null;
  athleteName: string | null;
  /** Who the balance is charged to or credited to (name only), shown before posting; null with no payer. */
  payerName: string | null;
  /** Positive = the family owes (invoice); negative = the academy owes (wallet credit). */
  amount: Money | null;
  kind: "invoice" | "credit" | null;
  dueOn: IsoDate | null;
  errors: readonly { code: string; message: string }[];
}

export interface OpeningBalancesResult extends ImportJobFields {
  dryRun: boolean;
  total: number;
  valid: number;
  invalid: number;
  fileErrors: readonly string[];
  ignoredColumns: readonly string[];
  rows: readonly OpeningBalanceRow[];
  /** Posted by a commit inside the request (0 on a dry run or when the commit was queued). */
  invoices: number;
  credits: number;
}

// --- console read models ----------------------------------------------------------------------

export interface AdminOrderRow extends OrderRow {
  scopeName: string;
  paidFromWallet: Money;
  paidByCard: Money;
  invoiceNumber: string | null;
  openReturns: number;
  pendingRefunds: number;
}

export interface OrderDraftLine {
  productId: ProductId | null;
  /** Free-form lines (a one-off event entry) set these instead of `productId`. */
  kind?: OrderKind;
  description?: string;
  unitMinor?: number;
  variant?: string | null;
  athleteId?: Id<"athlete"> | null;
  quantity: number;
  /** Membership lines: charge only from this date to the period end. */
  prorateFrom?: IsoDate | null;
}

export interface OrderDraft {
  payerUserId: Id<"user">;
  scopeId?: Id<"scope">;
  lines: readonly OrderDraftLine[];
  promoCode?: string | null;
  /** Apply the household sibling rule to membership / session-pack lines. */
  applySiblingDiscount?: boolean;
  note?: string | null;
}

export interface OrderQuote {
  lines: readonly (OrderLineView & { discountLabel: string | null })[];
  subtotal: Money;
  discount: Money;
  tax: Money;
  total: Money;
  currency: string;
  issuer: IssuerView | null;
  promo: { code: string; applied: boolean; message: string | null } | null;
  /** Problems that would block creating this order. */
  problems: readonly { field: string; message: string }[];
}

export interface PayerOption extends PayerRef {
  children: readonly { id: Id<"athlete">; name: string }[];
  walletBalance: Money;
}

export interface WalletRow {
  payer: PayerRef;
  balance: Money;
  usable: Money;
  expiringSoon: Money;
  grants: number;
  lastActivityAt: Iso | null;
}

export interface WalletActivityRow {
  id: string;
  at: Iso;
  payer: PayerRef;
  kind: LedgerTxnKind;
  source: CreditSource | null;
  amount: Money;
  reason: string;
  expiresOn: IsoDate | null;
  actorName: string | null;
}

export interface LedgerSummary {
  currency: string;
  accounts: readonly { account: LedgerAccount; balance: Money }[];
  /** Sum of every account — always 0. */
  net: Money;
  transactions: number;
}

export interface PaymentPlanView extends PaymentPlan {
  payer: PayerRef;
  invoiceNumber: string | null;
  paidMinor: number;
  nextDue: { dueOn: IsoDate; amount: Money } | null;
}

export interface DunningRow {
  invoiceId: Id<"invoice">;
  invoiceNumber: string;
  payer: PayerRef;
  athleteName: string;
  amountDue: Money;
  dueOn: IsoDate;
  autopay: boolean;
  state: DunningState;
}

export interface CommerceSettings {
  currency: string;
  refundApprovalThreshold: Money;
  sibling: SiblingRule;
  freeze: FreezePolicy;
  /** `suspendAfterDays` is read-only: it equals `graceDays` (a patch never sends it). */
  dunning: DunningPolicy;
  /**
   * Billing day 1: the ONE renewal grace (`commerce.dunning.graceDays`, 0–60 days) — reminders say
   * "Pay by" due + grace and an unpaid membership is suspended that day.
   */
  graceDays: number;
  prorateFirstPeriod: boolean;
  maxInstalments: number;
  /** Default expiry for make-up credit, days; null = never. */
  makeUpCreditExpiryDays: number | null;
  /** Document number prefixes (`INV-00042`): 2–6 capital letters or digits each. */
  numbering: { invoicePrefix: string; creditNotePrefix: string; orderPrefix: string };
  /** Spec 058 E.44: suggest a cheaper plan or pack from attendance. Off by default. */
  planRecommendations: boolean;
  /** FX decision D-2: the currency reports convert into (ISO 4217); null = `currency`. */
  reportingCurrency: string | null;
  /** `instalments: false` — instalment plans are not available yet: hide the option. */
  can: { edit: boolean; instalments?: boolean };
}

/** What the Memberships settings form may change: the dunning policy without its suspension day. */
export type CommerceSettingsPatch = Partial<
  Omit<CommerceSettings, "currency" | "can" | "dunning">
> & {
  dunning?: Omit<DunningPolicy, "suspendAfterDays">;
};

/** Value-only reasons (numbers, no names) the client words in en/ar/ru. */
export type PlanRecommendationReason =
  | { code: "typical_attendance"; sessionsPerMonth: number; months: number }
  | { code: "monthly_cost"; currentMinor: number; offerMinor: number; currency: string }
  | { code: "saving"; savingMinor: number; savingBps: number; currency: string };

export interface MembershipRecommendation {
  membershipId: string;
  /** False while the academy has recommendations off — show nothing. */
  enabled: boolean;
  recommendation: {
    offerId: string;
    kind: "plan" | "pack";
    offerName: string;
    currency: string;
    monthlyMinor: number;
    savingMinor: number;
    reasons: readonly PlanRecommendationReason[];
  } | null;
}

/** Spec 058 E.43 — the academy's credit burn forecast (counts only; allowance lots left out). */
export interface CreditForecast {
  /** Credit units available now. */
  available: number;
  /** Net units consumed per rolling week, oldest first (the last is the 7 days to now). */
  weeklyConsumed: readonly number[];
  /** Expected units consumed next week. */
  weeklyBurn: number;
  /** Weeks until the available units run out at that pace; null when nothing is being used. */
  weeksOfCover: number | null;
  /** Units expected to expire unused. */
  expectedExpiredUnits: number;
  /** Weeks of history the forecast stands on. */
  basedOn: number;
}

/** Spec 058 E.43 — one upcoming bookable session of a recurring series, forecast from its trend. */
export interface SessionFill {
  eventId: string;
  title: string;
  startsAt: string;
  /** Seats; null = no limit. */
  capacity: number | null;
  /** Live bookings now. */
  booked: number;
  expectedBooked: number;
  fillPercent: number | null;
  likelyFull: boolean;
  /** Past occurrences the forecast stands on. */
  basedOn: number;
}

// --- spec 058: session bookings, funding, waitlists, pauses, reports ------------------------------

/** Seats on a bookable session (null = no limit). */
export interface SessionSeats {
  eventId: string;
  bookable: boolean;
  capacity: number | null;
  booked: number;
  left: number | null;
}

/** One athlete's seat on a bookable session. */
export interface SessionBooking {
  id: string;
  eventId: string;
  athleteId: string;
  athleteName: string;
  status: "booked" | "cancelled";
  bookedAt: string;
  cancelledAt: string | null;
  cancelReason: string | null;
  /** Online PAYG payment still owed: a held place or an attended session kept by staff. */
  waitingForPayment?: BookingPaymentDue | null;
}

/**
 * Owner decision D4 (2026-11-14): an online pay-as-you-go booking is paid BEFORE it is confirmed.
 * Open the ordinary invoice payment sheet for `invoiceId`.
 *
 * A held row (`attended` absent) has a countdown: unpaid by `payBy` (or a failed payment) releases
 * the seat. A row with `attended: true` is "attended, still owed": staff kept the attended session,
 * `payBy` is the invoice's due date, and there is no countdown and no seat release. Show it as
 * owed, never with release copy.
 */
export interface BookingPaymentDue {
  invoiceId: string;
  /** VAT included, integer minor units: what is still outstanding on the invoice (less any part paid). */
  amountMinor: number;
  currency: string;
  payBy: string;
  /** Staff kept an attended session whose invoice is still owed; absent for a held place. */
  attended?: boolean;
}

/** `POST /events/:id/bookings`: the booking and the payment it waits for (D4), if any. */
export interface BookedSession extends SessionBooking {
  /** Optional for adapters that predate D4 (the server always sends it). */
  paymentDue?: BookingPaymentDue | null;
  /** Item 7: a desk pay-as-you-go booking collected at the desk — the invoice to take now. */
  invoiceToCollect?: { invoiceId: string; amountMinor: number; currency: string } | null;
}

/** Item 9: a price as the family sees it — VAT included or not, and the VAT part (minor units). */
export interface FamilyPrice {
  vatIncluded: boolean;
  rateBps: number;
  /** The headline: VAT included when `vatIncluded`, else before VAT. */
  amountMinor: number;
  netMinor: number;
  vatMinor: number;
  totalMinor: number;
  currency: string;
}

/** D1: how a membership's first cycle was worked out ("18 of 30 days: 5 of 8 sessions"). */
export interface FirstCycle {
  periodStart: string;
  periodEnd: string;
  nextBillOn: string;
  days: number;
  ofDays: number;
  prorated: boolean;
  priceMinor: number;
  ofPriceMinor: number;
  sessions: number | null;
  ofSessions: number | null;
  working: string;
}

/** Item 8: `GET /commerce/offers?athleteId=` — what the academy offers this child. */
export interface ChildOffers {
  athleteId: string;
  plans: readonly {
    id: string;
    name: string;
    description: string;
    cadence: string;
    price: FamilyPrice;
    allowanceMode: "fixed_cycle" | "weekly_frequency" | null;
    sessionsPerCycle: number | null;
    sessionsPerWeek: number | null;
    cycleAnchor: "calendar_month" | "subscription_start";
    joiningToday: FirstCycle & { familyPrice: FamilyPrice };
  }[];
  packs: readonly {
    id: string;
    name: string;
    description: string;
    price: FamilyPrice;
    credits: number;
    validityDays: number;
  }[];
  policy: {
    cancelWindowHours: number;
    lateCancel: "release" | "forfeit";
    noShow: "release" | "forfeit";
  };
}

export interface SessionBookings {
  seats: SessionSeats;
  bookings: readonly SessionBooking[];
  can: { manage: boolean };
}

/** Spec 058 AC-10 — what would pay for a booking, before the family confirms. */
export interface BookingFundingQuote {
  source: "allowance" | "credits" | "payg" | "none";
  reason: "no_eligible_source" | "payg_not_allowed" | null;
  draws: readonly { grantId: string; units: number }[];
  units: number;
  /** PAYG: the price after the sibling discount and the promotion (minor units). */
  amountMinor: number | null;
  currency: string | null;
  paygRateId: string | null;
  remainingAfter: number;
  cancelDeadline: string;
  override: boolean;
  /** PAYG: the price before discounts (minor units). */
  listMinor: number | null;
  siblingMinor: number;
  promotionMinor: number;
  /** Why a typed promotion code doesn't apply; null when it does (or none was typed). */
  promotionMessage: string | null;
  /** Spec 058 E.24: the academy lets the family pick the source (`funding.parentOverride`). */
  parentOverride: boolean;
  /** The eligible sources in the funding order; empty unless `parentOverride`. */
  options: readonly BookingFundingOption[];
  /**
   * D4: show "Pay for this session" only when true (policy allows it, a rate prices it, the family
   * books, and online payment is possible now). Optional for adapters that predate it.
   */
  paygAvailable?: boolean;
  /** When pay as you go is paid: `online` before the booking is confirmed, else later. */
  paygMode?: "online" | "on_arrival" | "invoice_after";
  /** Item 9: the pay-as-you-go price as the family sees it, or null. */
  familyPrice?: FamilyPrice | null;
}

/** One source the family may pick in the booking sheet (spec 058 E.24). */
export interface BookingFundingOption {
  /** What `prefer` takes back: the lot id (egr_…) or "payg". */
  prefer: string;
  source: "allowance" | "credits" | "payg";
  /** The lot's kind; null for pay as you go. */
  grantSource: EntitlementLot["source"] | null;
  /** Units this booking takes from it (0 for pay as you go). */
  units: number;
  available: number;
  expiresOn: IsoDate | null;
  amountMinor: number | null;
  currency: string | null;
}

export interface SessionBookingQuote {
  /** false: the academy's bookings only take a seat (`booking.funding` off). */
  funded: boolean;
  seats: SessionSeats;
  quote: BookingFundingQuote | null;
}

/** Spec 058 E.39 — a place in a full session's waitlist. */
export interface SessionWaitlistEntry {
  id: string;
  eventId: string;
  athleteId: string;
  athleteName: string;
  status: "waiting" | "offered" | "accepted" | "declined" | "expired" | "left";
  /** 1-based place among those still waiting; null once offered or done. */
  position: number | null;
  joinedAt: string;
  /** While offered: book before this time. */
  offerExpiresAt: string | null;
}

export interface SessionWaitlist {
  eventId: string;
  waiting: number;
  entries: readonly SessionWaitlistEntry[];
}

/** Spec 058 E.37 — a desk freeze / injury pause, applied to billing and session lots. */
export interface MembershipPauseResult {
  membershipId: string;
  currentPeriodEnd: IsoDate;
  nextBillOn: IsoDate | null;
  days: number;
  lotsExtended: number;
  bookingsReleased: number;
}

export type SessionReportGroup = "programme" | "coach" | "venue" | "kind";

/** Spec 058 E.41 — funded bookings for one programme / coach / venue / kind. */
export interface SessionUtilisationRow {
  key: string;
  label: string;
  bookings: number;
  attended: number;
  forfeited: number;
  released: number;
  open: number;
  unitsUsed: number;
  /** Earned in the window: PAYG amounts + units used at their lot's list price. */
  earned: readonly Money[];
}

/** Spec 058 E.41 — the unused-units liability for one currency over the window. */
export interface UnitRollForward {
  /** null: lots with no price (make-up, trial, staff adjustments). */
  currency: string | null;
  openingUnits: number;
  grantedUnits: number;
  usedUnits: number;
  forfeitedUnits: number;
  expiredUnits: number;
  otherUnits: number;
  closingUnits: number;
  openingMinor: number;
  grantedMinor: number;
  usedMinor: number;
  forfeitedMinor: number;
  expiredMinor: number;
  otherMinor: number;
  closingMinor: number;
}

/** Spec 058 E.41 — one funded booking (the reconciliation export by session; no names). */
export interface SessionFundingRow {
  bookingId: string;
  sessionId: string;
  startsAt: string | null;
  programme: string;
  kind: string;
  source: string;
  status: string;
  units: number;
  amountMinor: number | null;
  currency: string | null;
  listMinor: number | null;
  siblingMinor: number;
  promotionMinor: number;
}

/** The payouts CSV file the server builds (money in minor units beside the currency; CRLF). */
export interface ConnectPayoutsCsv {
  filename: string;
  csv: string;
  /** Data rows, header excluded. */
  rows: number;
}

/** Which part of the session report the CSV holds (spec 058 E.41). */
export type SessionReportCsvPart = "utilisation" | "rollforward" | "sessions";

/** The CSV file the server builds (money in `…(minor units)` columns; CRLF; no names). */
export interface SessionReportCsv {
  filename: string;
  csv: string;
  /** Data rows, header excluded. */
  rows: number;
  /** True when the sessions part was cut at 5,000 rows. */
  truncated: boolean;
}

export interface SessionReport {
  from: IsoDate;
  to: IsoDate;
  by: SessionReportGroup;
  rows: readonly SessionUtilisationRow[];
  rollForward: readonly UnitRollForward[];
  sessions: readonly SessionFundingRow[];
  truncated: boolean;
}

/** Row 2.48 / decision D-2 — an exchange rate finance staff entered for a currency the ECB lacks. */
export interface FxManualRate {
  from: string;
  to: string;
  /** Units of `to` per 1 unit of `from` (major units). */
  rate: number;
  rateDate: IsoDate;
  setAt: string;
}

export interface FxRatesView {
  reportingCurrency: string;
  /** Newest first; append-only (a correction is a newer entry). */
  rates: readonly FxManualRate[];
  /** Movements still not converted into the reporting currency, per original currency. */
  unconverted: readonly { currency: string; count: number }[];
}

export interface ZatcaProfile {
  entityId: string;
  enabled: boolean;
  /** B2C simplified invoices (reported within 24h) vs B2B standard (cleared before issue). */
  defaultKind: "simplified" | "standard";
  address: ZatcaAddress;
  invoicePrefix: string;
  /** Next invoice counter value (ICV) for the device. */
  nextIcv: number;
  /** CSID onboarding state — server-owned (the OTP onboarding moves it); credentials never leave the server. */
  onboarding: "not_started" | "compliance_csid" | "production_csid";
}

/** The entity's Phase 2 CSID in this deployment's Fatoora environment — facts only, no secrets. */
export interface ZatcaCsid {
  /** fake (local / test) · sandbox (non-prod) · production. */
  environment: string;
  issuedAt: Iso;
  expiresAt: Iso;
  /** The compliance sample documents ZATCA checked during onboarding. */
  checks: readonly { document: string; status: string }[];
}

/** One signed document in the clearance (B2B) / reporting (B2C) queue. */
export interface ZatcaSubmission {
  documentId: string;
  documentKind: string;
  number: string;
  mode: string;
  /** pending · cleared · reported · rejected · failed */
  status: string;
  attempts: number;
  nextAttemptAt: Iso;
  messages: readonly string[];
  updatedAt: Iso;
}

export interface InvoicingEntityView {
  entity: Pick<
    BusinessEntity,
    "id" | "legalName" | "country" | "type" | "status" | "assignedScopeIds"
  >;
  vatNumberMasked: string;
  crNumberMasked: string;
  regime: TaxRegime;
  missing: readonly string[];
  zatca: ZatcaProfile | null;
  zatcaMissing: readonly string[];
  zatcaCsid: ZatcaCsid | null;
}

export interface InvoicingSettingsView {
  entities: readonly InvoicingEntityView[];
  /** Each organization / branch and the entity it invoices through (own or inherited). */
  scopes: readonly {
    scopeId: Id<"scope">;
    name: string;
    kind: string;
    depth: number;
    entityId: string | null;
    inheritedFrom: string | null;
    regime: TaxRegime | null;
  }[];
  numbering: { invoicePrefix: string; creditNotePrefix: string; orderPrefix: string };
  /** The Fatoora environment onboarding talks to here. */
  zatcaEnvironment: string;
  /** Clearance / reporting queue counts by status. */
  zatcaSubmissions: Readonly<Record<string, number>>;
  can: { edit: boolean };
}

/** An invoice as a file: `content` is the base64 PDF (the console saves it, the app shares it). */
export interface InvoiceFile {
  filename: string;
  contentType: "application/pdf";
  content: string;
}

/** The invoice PDF's language for a UI locale: Arabic for Arabic, English otherwise (no Russian layout). */
export const invoicePdfLang = (locale: string): "en" | "ar" =>
  locale.toLowerCase().startsWith("ar") ? "ar" : "en";

/** The PDF bytes of an `InvoiceFile` (its `content` is base64). */
export const invoicePdfBytes = (file: InvoiceFile): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(file.content), (c) => c.charCodeAt(0));

export interface ZatcaPreview {
  ready: boolean;
  missing: readonly string[];
  data: ZatcaInvoiceData | null;
}

export type DiscountDraft = Omit<Discount, "id" | "redemptions" | "createdAt">;

/** A membership (fee) plan as the console manages it: the plan plus whether it can be chosen. */
export type FeePlan = MembershipPlan & { active: boolean };

/** What the fee plans form sends. The price is whole minor units in the plan's currency. */
export type FeePlanDraft = Omit<FeePlan, "id">;

export interface CommerceBulkResult {
  ok: readonly string[];
  failed: readonly { id: string; message: string }[];
}

// --- the API ----------------------------------------------------------------------------------

// --- schools that pay (ACA-783) ---------------------------------------------------------------

/** A school's postal address on its invoices (every part present). */
export interface SchoolAddress {
  street: string;
  buildingNumber: string;
  district: string;
  city: string;
  postalCode: string;
  /** ISO 3166-1 alpha-2. */
  country: string;
  additionalNumber?: string;
}

/**
 * A school billing account (`finance.manage` at the academy root). The contact is a person at
 * the school, not a user: personal data, shown to finance staff only.
 */
export interface SchoolBillingAccount {
  id: string;
  kind: "school";
  legalName: string;
  taxNumber: string | null;
  contactName: string | null;
  contactEmail: string | null;
  /** Payment terms in days (0 to 120): a school invoice falls due this many days after issue. */
  termsDays: number;
  currency: string;
  status: "active" | "archived";
  address: SchoolAddress | null;
  version: number;
  athleteCount: number;
  purchaseOrderCount: number;
  createdAt: Iso;
  updatedAt: Iso;
}

/** An athlete on a school billing account with the school's share. */
export interface SchoolAccountAthlete {
  athleteId: Id<"athlete">;
  /** `percent`: a whole percent 1 to 100; `fixed_minor`: an integer in minor units. */
  splitKind: "percent" | "fixed_minor";
  splitValue: number;
  validFrom: IsoDate;
  /** Inclusive last day, or null = open ended. */
  validTo: IsoDate | null;
}

/**
 * A purchase order under an account. `capMinor` (VAT included) is a hard cap; `drawnMinor` is the
 * total of its invoices that are not void, `remainingMinor` what is left (null: no limit).
 */
export interface SchoolPurchaseOrder {
  id: string;
  accountId: string;
  number: string;
  capMinor: number | null;
  drawnMinor: number;
  remainingMinor: number | null;
  validFrom: IsoDate;
  validTo: IsoDate | null;
  status: "open" | "closed";
  version: number;
  createdAt: Iso;
  updatedAt: Iso;
}

/** One school invoice on the account's record: an ordinary invoice billed to the school. */
export interface SchoolInvoice {
  invoiceId: Id<"invoice">;
  number: string;
  /** `direct`: lines typed for the school; `split`: the school's shares of a split charge. */
  kind: "direct" | "split";
  status: string;
  issuedOn: IsoDate;
  dueOn: IsoDate;
  total: Money;
  amountDue: Money;
  purchaseOrderId: string | null;
  purchaseOrderNumber: string | null;
  /** Athletes a split invoice covers (0 for a direct one). */
  athleteCount: number;
}

export interface SchoolInvoices {
  invoices: readonly SchoolInvoice[];
  /** What the school still owes over these invoices, in the account's currency. */
  outstanding: Money;
}

/** A charge to split between the schools that pay for the athletes and their families. */
export interface SchoolSplitInput {
  /** On every invoice it makes, at most 200 characters. */
  description: string;
  /** The charge per athlete BEFORE VAT, integer minor units above zero. */
  amountMinor: number;
  currency: string;
  athletes: readonly {
    athleteId: Id<"athlete">;
    /** Who pays the family's part; absent: the athlete's membership or registered payer. */
    payerUserId?: string | null;
  }[];
  /** The day whose shares apply; absent: today. */
  onDay?: IsoDate | null;
}

/** How a charge divides, per athlete and per account (before VAT), worked out by the server. */
export interface SchoolSplitQuote {
  athletes: readonly {
    athleteId: Id<"athlete">;
    athleteName: string;
    charge: Money;
    shares: readonly {
      accountId: string;
      accountName: string;
      splitKind: "percent" | "fixed_minor";
      splitValue: number;
      share: Money;
    }[];
    family: Money;
    /** Whether someone is known to pay the family's part (none is needed when it is zero). */
    payerKnown: boolean;
  }[];
  accounts: readonly {
    accountId: string;
    accountName: string;
    athleteCount: number;
    total: Money;
  }[];
  family: Money;
}

export interface SchoolSplitResult {
  schoolInvoices: readonly {
    accountId: string;
    invoiceId: Id<"invoice">;
    number: string;
    total: Money;
  }[];
  familyInvoices: readonly {
    athleteId: Id<"athlete">;
    invoiceId: Id<"invoice">;
    number: string;
    total: Money;
  }[];
}

export interface CommerceApi {
  // family: wallet & cards
  wallet(): Promise<WalletView>;
  /** Session units per child the caller pays for (spec 058 E.23). */
  myEntitlements(): Promise<readonly ChildEntitlements[]>;
  savedPaymentMethods(): Promise<readonly SavedPaymentMethod[]>;
  /** After the device's card sheet completed a SetupIntent: store brand/last4/expiry + provider ref only. */
  addPaymentMethod(
    input: Idempotent & CardSetupResult & { makeDefault?: boolean },
  ): Promise<SavedPaymentMethod>;
  setDefaultPaymentMethod(
    input: Idempotent & { paymentMethodId: string },
  ): Promise<readonly SavedPaymentMethod[]>;
  setAutopay(
    input: Idempotent & { paymentMethodId: string; enabled: boolean },
  ): Promise<readonly SavedPaymentMethod[]>;
  removePaymentMethod(
    input: Idempotent & { paymentMethodId: string },
  ): Promise<readonly SavedPaymentMethod[]>;

  // family: orders, payment, refunds, returns, cases
  myOrders(query?: { status?: OrderStatus }): Promise<readonly OrderRow[]>;
  order(id: OrderId): Promise<OrderView>;
  paymentQuote(query: { invoiceId?: Id<"invoice">; orderId?: OrderId }): Promise<PaymentQuote>;
  /** Wallet credit first (up to `walletMinor`), the rest on the card. Payer only. */
  payWithSplit(
    input: Idempotent & {
      invoiceId?: Id<"invoice">;
      orderId?: OrderId;
      walletMinor: number;
      paymentMethodId: string | null;
    },
  ): Promise<PaymentResult>;
  requestRefund(
    input: Idempotent & {
      orderId: OrderId;
      amountMinor: number;
      destination: "card" | "wallet" | "original";
      reason: RefundReason;
      note: string;
    },
  ): Promise<RefundView>;
  requestReturn(
    input: Idempotent & {
      orderId: OrderId;
      lineId: OrderLineId;
      quantity: number;
      reason: ReturnReason;
      resolution: ReturnResolution;
      exchangeVariant?: string | null;
      note: string;
    },
  ): Promise<ReturnView>;
  myCases(): Promise<readonly CaseView[]>;
  resolutionCase(id: CaseId): Promise<CaseView>;
  openCase(
    input: Idempotent & {
      category: CaseCategory;
      subject: string;
      description: string;
      orderId?: OrderId | null;
      athleteId?: Id<"athlete"> | null;
    },
  ): Promise<CaseView>;
  /** `fileIds`: the payer's `commerce_attachment` uploads (up to 5). */
  replyToCase(
    input: Idempotent & { caseId: CaseId; body: string; fileIds?: readonly string[] },
  ): Promise<CaseView>;
  /** Payer: freeze an active membership (policy-checked); pushes the period end out. */
  freezeMembership(
    input: Idempotent & {
      membershipId: Id<"membership">;
      from: IsoDate;
      until: IsoDate;
      reason: string;
    },
  ): Promise<Membership>;

  /** Save a card: a SetupIntent for the device's card sheet (Stripe test mode until Connect). */
  createCardSetup(input: Idempotent): Promise<CardSetupIntent>;

  // console: invoices (Finance › Invoices)
  /** A one-off invoice; posted to the ledger. Needs `finance.manage`. */
  issueInvoice(input: Idempotent & IssueInvoiceInput): Promise<AdminInvoiceRow>;
  /**
   * Import balances from another system (2.29): a dry run reports each row; a commit posts the
   * valid rows (opening invoices + wallet credit) as a background job (row 20.14) — a larger
   * file answers `queued: true` at once. Needs `finance.manage`.
   */
  importOpeningBalances(
    input: Idempotent & { csv: string; dryRun: boolean },
  ): Promise<OpeningBalancesResult>;
  /** Void unpaid invoices (a reversing posting each); paid ones need a refund instead. */
  voidInvoices(
    input: Idempotent & { invoiceIds: readonly Id<"invoice">[]; reason: string },
  ): Promise<CommerceBulkResult>;
  /** Remind the payers of open invoices (once a day per invoice). */
  remindInvoices(
    input: Idempotent & { invoiceIds: readonly Id<"invoice">[] },
  ): Promise<CommerceBulkResult>;
  /**
   * Record a bank transfer or cash payment against an open invoice (the pilot's fallback while
   * online card payments wait for Stripe Connect). `finance.manage` or `payments.record_desk`.
   */
  recordInvoicePayment(
    input: Idempotent & {
      invoiceId: Id<"invoice">;
      method: ManualPaymentMethod;
      amountMinor: number;
      reference: string;
    },
  ): Promise<AdminInvoiceRow>;

  // console: Stripe Connect (Settings › Payments) — `finance.manage`
  connectStatus(): Promise<ConnectStatus>;
  /** Creates the academy's connected account on first use; returns a fresh hosted onboarding link. */
  startConnectOnboarding(
    input: Idempotent & { returnUrl: string; refreshUrl: string; country?: string | null },
  ): Promise<{ url: string; expiresAt: Iso; status: ConnectStatus }>;
  /**
   * "I already have a Stripe account": a one-time Stripe Connect OAuth URL (Standard). Stripe
   * redirects to `redirectUri` with `code` + `state`; hand both to `completeConnectOAuth`.
   */
  startConnectOAuth(input: { redirectUri: string }): Promise<{ url: string }>;
  completeConnectOAuth(input: Idempotent & { code: string; state: string }): Promise<ConnectStatus>;
  connectPayouts(): Promise<{ payouts: readonly ConnectPayout[]; status: ConnectStatus }>;
  /** Spec 058 E.41: the recent payouts as a CSV (`finance.manage` + `reports.export`, audited). */
  connectPayoutsCsv(): Promise<ConnectPayoutsCsv>;
  /** The merchant wallet per currency and Academorix Pay's fee in basis points. */
  connectBalance(): Promise<{
    balances: readonly MerchantBalance[];
    feeBps: number;
    /** Absent on older servers (= `ok`). */
    stripe?: StripeReadState;
  }>;

  // console: orders
  adminOrders(query?: {
    status?: OrderStatus;
    kind?: OrderKind;
    payerUserId?: Id<"user">;
  }): Promise<readonly AdminOrderRow[]>;
  adminProducts(): Promise<readonly Product[]>;
  /** A new membership plan on the academy's price list (discounts.manage); prices change by version. */
  createMembershipPlan(
    input: Idempotent & {
      name: string;
      cadence: Cadence;
      priceMinor: number;
      currency: string;
      description: string;
      active: boolean;
    },
  ): Promise<MembershipPlan>;
  /** A new session pack: a catalogue product of kind `session_pack` with its credits (discounts.manage). */
  createSessionPack(
    input: Idempotent & {
      name: string;
      description: string;
      priceMinor: number;
      currency: string;
      sessions: number;
      active: boolean;
    },
  ): Promise<Product>;
  /**
   * `q` matches payer name, email or a child's name; `limit` at most 500; `ids` (user ids, at most 100) returns only
   * those payers, so a screen that holds a few ids asks for exactly them.
   */
  adminPayers(query?: {
    q?: string;
    limit?: number;
    ids?: readonly string[];
  }): Promise<readonly PayerOption[]>;
  quoteOrder(draft: OrderDraft): Promise<OrderQuote>;
  /** `submit: true` issues the invoice and moves it to pending_payment; otherwise a draft. */
  createOrder(input: Idempotent & OrderDraft & { submit: boolean }): Promise<OrderView>;
  transitionOrders(
    input: Idempotent & { orderIds: readonly OrderId[]; to: OrderStatus; note?: string | null },
  ): Promise<CommerceBulkResult>;
  /**
   * Reception settles an invoiced order in person: the whole amount due, by cash or card
   * terminal, with the terminal / receipt reference. Posts cash-drawer or terminal-clearing
   * against the payer's receivable; audited. Needs `payments.record_desk` and the caller's open
   * till (front desk X.71) — refused without one; the till issues the receipt.
   */
  recordDeskPayment(
    input: Idempotent & { orderId: OrderId; method: DeskPaymentMethod; reference: string },
  ): Promise<OrderView>;
  /**
   * The saved cards of an order's payer for "Card on file" at the desk (`payments.record_desk`):
   * brand, last 4, expiry and whether each can be charged now; another academy's order is
   * not_found.
   */
  deskSavedCards(orderId: OrderId): Promise<DeskSavedCards>;
  /**
   * Charge the order's payer's saved card for the whole amount due, at the desk without a till
   * (on an open till use `takeTillPayment` with `card_on_file`). Needs `payments.record_desk` and
   * the payer's consent (`payerConsented: true`, recorded on the audit entry); off-session on the
   * academy's account. A decline is `failed_precondition` and nothing is taken; the invoice is
   * marked paid when the provider confirms.
   */
  chargeDeskCardOnFile(
    input: Idempotent & { orderId: OrderId; paymentMethodId: string; payerConsented: boolean },
  ): Promise<{ order: OrderView; cardCharge: DeskCardCharge }>;
  /**
   * The academy's card terminal (Stripe Terminal, ACA-2792 wave h5): its Ops switch, whether Stripe offers Terminal in
   * the academy's Stripe account country, the account and the reader location, and the first blocker
   * (`payments.record_desk` or `finance.manage`).
   */
  terminalStatus(): Promise<TerminalStatus>;
  /**
   * Set the card terminal's reader location (the desk's name and address) on the academy's Stripe account
   * (`finance.manage`); refused while the switch is off or Stripe does not offer Terminal there.
   */
  setTerminalLocation(
    input: Idempotent & { displayName: string; address: TerminalLocationAddress },
  ): Promise<TerminalStatus>;
  /**
   * A connection token for the staff app's Stripe Terminal SDK, on the academy's own account and limited to its
   * location (`payments.record_desk`). A bearer secret: hand it to the SDK and drop it.
   */
  terminalConnectionToken(input: Idempotent): Promise<TerminalConnectionToken>;
  /**
   * Start a card-present payment for an order's whole amount due (`payments.record_desk`); the SDK collects and
   * confirms it on the reader, and the invoice settles when the provider confirms.
   */
  startTerminalPayment(input: Idempotent & { orderId: OrderId }): Promise<TerminalPayment>;
  /**
   * A hosted pay link for one open invoice (`finance.manage` or `payments.record_desk`): shown at
   * the desk as a QR to scan, or sent. A newer link revokes the older one; it expires in 14 days.
   * The URL is returned once — a replayed key is refused, so mint with a fresh key each time.
   */
  createInvoicePaymentLink(input: Idempotent & { invoiceId: Id<"invoice"> }): Promise<PayLink>;
  /**
   * The payer's own pay link for one of their open invoices (the app opens it in the browser to
   * pay by card). Only that invoice's payer; others get not_found. `failed_precondition` when the
   * invoice is not payable or the academy takes no card links ("pay the academy directly");
   * `resource_exhausted` after a few links in an hour. Returned once: mint with a fresh key.
   */
  createMyInvoicePayLink(input: Idempotent & { invoiceId: Id<"invoice"> }): Promise<PayerPayLink>;

  // console: money follow-ups (finance.manage)
  /** The academy's VAT answer and reminders. */
  vatStatus(): Promise<EntityVatStatus>;
  /** Open finance alerts first, newest first. */
  financeAlerts(): Promise<readonly FinanceAlert[]>;
  /** Resolve one alert with a note (3–500 characters); audited. */
  resolveFinanceAlert(
    input: Idempotent & { alertId: string; resolution: string },
  ): Promise<FinanceAlert>;
  /** The cash / transfer / terminal payments recorded on an invoice. */
  invoicePayments(invoiceId: Id<"invoice">): Promise<readonly InvoicePayment[]>;
  /** Reverse one recorded payment (reason 5–300 characters; never a card or wallet payment). */
  reverseInvoicePayment(
    input: Idempotent & { invoiceId: Id<"invoice">; paymentId: string; reason: string },
  ): Promise<{ invoiceId: string; status: string; amountDue: Money; reversed: Money }>;
  /** Credit the unpaid balance of a part-paid invoice (a credit note; no money moves). */
  creditInvoiceBalance(
    input: Idempotent & { invoiceId: Id<"invoice">; reason: string },
  ): Promise<{ creditNoteId: string | null; balance: Money; status: string }>;
  /** The accountant's CSV of invoices and credit notes issued in a period (≤ 400 days). */
  exportTaxDocuments(
    input: Idempotent & { from: IsoDate; to: IsoDate },
  ): Promise<TaxDocumentsExport>;
  /** A credit note as a PDF (en / ar). */
  creditNotePdf(query: { creditNoteId: string; lang: "en" | "ar" }): Promise<InvoiceFile>;

  // console: refunds (approval queue)
  adminRefunds(query?: { status?: Refund["status"] }): Promise<readonly RefundView[]>;
  issueRefund(
    input: Idempotent & {
      orderId?: OrderId;
      invoiceId?: Id<"invoice">;
      amountMinor: number;
      /** `original` = the way the invoice was paid when that covers it, else wallet credit. */
      destination: RefundDestination | "original";
      reason: RefundReason;
      note: string;
    },
  ): Promise<RefundView>;
  /** A cash / bank transfer / terminal refund was handed back (`invoices.refund`). */
  markRefundPaidOut(
    input: Idempotent & { refundId: RefundId; reference: string },
  ): Promise<RefundView>;
  decideRefunds(
    input: Idempotent & { refundIds: readonly RefundId[]; approve: boolean; note?: string | null },
  ): Promise<CommerceBulkResult>;

  // console: returns
  adminReturns(query?: { status?: ReturnStatus }): Promise<readonly ReturnView[]>;
  advanceReturns(
    input: Idempotent & { returnIds: readonly ReturnId[]; to: ReturnStatus; note?: string | null },
  ): Promise<CommerceBulkResult>;

  // console: disputes
  adminDisputes(): Promise<readonly DisputeView[]>;
  addDisputeEvidence(
    input: Idempotent & {
      disputeId: DisputeId;
      kind: EvidenceKind;
      name: string;
      /** What the bank reads (sent to Stripe on submit); never returned. */
      text?: string;
      /** A clean `dispute_evidence` upload by the caller (`FileDropzone`). */
      fileId?: Id<"file">;
    },
  ): Promise<DisputeView>;
  submitDisputeEvidence(input: Idempotent & { disputeId: DisputeId }): Promise<DisputeView>;
  acceptDisputes(
    input: Idempotent & { disputeIds: readonly DisputeId[] },
  ): Promise<CommerceBulkResult>;

  // console: resolution cases
  adminCases(query?: {
    status?: CaseStatus;
    assigneeUserId?: Id<"user">;
  }): Promise<readonly CaseView[]>;
  adminAssignees(): Promise<readonly { userId: Id<"user">; name: string; role: string }[]>;
  createCase(
    input: Idempotent & {
      payerUserId: Id<"user">;
      category: CaseCategory;
      priority?: CasePriority;
      subject: string;
      description: string;
      orderId?: OrderId | null;
      athleteId?: Id<"athlete"> | null;
      assigneeUserId?: Id<"user"> | null;
    },
  ): Promise<CaseView>;
  updateCase(
    input: Idempotent & {
      caseId: CaseId;
      status?: CaseStatus;
      priority?: CasePriority;
      assigneeUserId?: Id<"user"> | null;
      /** `fileIds`: the caller's `commerce_attachment` uploads (up to 5). */
      note?: { body: string; internal: boolean; fileIds?: readonly string[] };
      /** Required to resolve; a credit outcome posts wallet credit, a refund outcome queues a refund. */
      outcome?: CaseOutcome;
    },
  ): Promise<CaseView>;
  assignCases(
    input: Idempotent & { caseIds: readonly CaseId[]; assigneeUserId: Id<"user"> | null },
  ): Promise<CommerceBulkResult>;

  // console: wallets
  adminWallets(): Promise<readonly WalletRow[]>;
  adminWalletActivity(query?: { payerUserId?: Id<"user"> }): Promise<readonly WalletActivityRow[]>;
  adminWallet(payerUserId: Id<"user">): Promise<WalletView & { payer: PayerRef }>;
  /** Needs `wallet.adjust`; positive = credit (optionally expiring), negative = debit. */
  adjustWallet(
    input: Idempotent & {
      payerUserId: Id<"user">;
      amountMinor: number;
      source: Exclude<CreditSource, "refund">;
      reason: string;
      expiresOn?: IsoDate | null;
    },
  ): Promise<WalletActivityRow>;
  adminLedgerSummary(): Promise<LedgerSummary>;

  // console: discounts & promo codes
  adminDiscounts(): Promise<readonly Discount[]>;
  upsertDiscount(input: Idempotent & DiscountDraft & { id?: DiscountId }): Promise<Discount>;

  // console: fee (membership) plans — `POST /commerce/admin/plans` (discounts.manage). The list is
  // `adminPlans` (it answers every plan, active or not, to staff who manage them).
  upsertPlan(input: Idempotent & FeePlanDraft & { id?: Id<"plan"> }): Promise<FeePlan>;
  setDiscountsActive(
    input: Idempotent & { ids: readonly DiscountId[]; active: boolean },
  ): Promise<CommerceBulkResult>;

  // console: payment plans & dunning
  adminPaymentPlans(): Promise<readonly PaymentPlanView[]>;
  createPaymentPlan(
    input: Idempotent & {
      invoiceId: Id<"invoice">;
      count: number;
      firstDueOn: IsoDate;
      interval: "monthly" | "biweekly";
      autopay: boolean;
      /** A promo code for a discount that targets payment plans; comes off before the split. */
      promoCode?: string;
    },
  ): Promise<PaymentPlanView>;
  cancelPaymentPlans(
    input: Idempotent & { planIds: readonly PaymentPlanId[] },
  ): Promise<CommerceBulkResult>;
  adminDunning(): Promise<readonly DunningRow[]>;

  /** Spec 058 E.44: a cheaper plan or pack for how the child attends (payer or finance staff). */
  membershipRecommendation(membershipId: string): Promise<MembershipRecommendation>;
  /** Spec 058 E.43: credit burn and expected breakage (entitlements.view). */
  creditForecast(): Promise<CreditForecast>;
  /** Spec 058 E.43: upcoming bookable sessions' expected fill (events.manage nodes only). */
  sessionFillForecast(days?: number): Promise<{ sessions: readonly SessionFill[] }>;

  /** Spec 058: seats + the live bookings the caller may see on a bookable session. */
  sessionBookings(eventId: string): Promise<SessionBookings>;
  /** Spec 058 AC-10: what would pay for booking this athlete, before confirming. */
  sessionBookingQuote(input: {
    eventId: string;
    athleteId: string;
    paygAuthorized?: boolean;
    prefer?: string;
    promoCode?: string;
    /** What this app can do: send `pay_sheet` only once it opens the payment sheet (D4). */
    clientCaps?: string[];
    /** Staff only (item 7): quote a desk pay-as-you-go booking and who pays. */
    paygCollect?: "desk" | "arrival";
    payerUserId?: string;
  }): Promise<SessionBookingQuote>;
  /** Book one athlete (funded from their sessions when the academy says so). */
  bookSession(
    input: Idempotent & {
      eventId: string;
      athleteId: string;
      paygAuthorized?: boolean;
      prefer?: string | null;
      promoCode?: string | null;
      /**
       * What this app can do. `pay_sheet` = it opens the payment sheet for `paymentDue`; without
       * it an academy taking pay as you go online answers `commerce_update_app_to_pay`.
       */
      clientCaps?: string[];
      /** Staff only (item 7): collect at the desk now, or when the child arrives. */
      paygCollect?: "desk" | "arrival";
      /** Staff only: the paying guardian of a desk pay-as-you-go booking. */
      payerUserId?: string;
    },
  ): Promise<BookedSession>;
  /** Cancel a booking (units back before the deadline, else the locked late-cancel rule). */
  cancelSessionBooking(
    input: Idempotent & { bookingId: string; reason?: string },
  ): Promise<SessionBooking>;
  /** Spec 058 E.39: the waitlist of a full session (managers: everyone; families: their own). */
  sessionWaitlist(eventId: string): Promise<SessionWaitlist>;
  joinSessionWaitlist(
    input: Idempotent & { eventId: string; athleteId: string; paygAuthorized?: boolean },
  ): Promise<SessionWaitlistEntry>;
  /** Leave the line, or decline an offer (the next family is offered the place). */
  leaveSessionWaitlist(input: Idempotent & { entryId: string }): Promise<SessionWaitlistEntry>;
  /** Spec 058 E.37: the desk freezes a membership or pauses it for an injury (orders.manage). */
  adminPauseMembership(
    input: Idempotent & {
      membershipId: string;
      from: IsoDate;
      until: IsoDate;
      kind: "freeze" | "injury";
      reason: string;
    },
  ): Promise<MembershipPauseResult>;
  /**
   * Spec 058 E.37: suggest an injury pause (from the medical status word only), and the freeze
   * days the membership already used in `year` (injury pauses not counted; ACA-671).
   */
  membershipPauseSuggestion(
    membershipId: string,
  ): Promise<{ suggestInjuryPause: boolean; year: number; daysUsedThisYear: number }>;
  /** Spec 058 E.41: utilisation, earned revenue, unit roll-forward and per-session rows. */
  sessionReport(query: {
    from: IsoDate;
    to: IsoDate;
    by?: SessionReportGroup;
  }): Promise<SessionReport>;
  /** Spec 058 E.41: the report as a CSV (`reports.export`, audited as `report.exported`). */
  sessionReportCsv(query: {
    from: IsoDate;
    to: IsoDate;
    by?: SessionReportGroup;
    part?: SessionReportCsvPart;
  }): Promise<SessionReportCsv>;
  /** Row 2.48: entered exchange rates + unconverted movements (finance.manage). */
  fxRates(): Promise<FxRatesView>;
  /** Enter a rate into the reporting currency; converts the movements it now covers. */
  setFxRate(
    input: Idempotent & { from: string; rate: number; rateDate: IsoDate },
  ): Promise<FxRatesView & { converted: number }>;

  // console: settings (Invoicing & tax · Memberships & discounts)
  commerceSettings(): Promise<CommerceSettings>;
  updateCommerceSettings(
    input: Idempotent & { patch: CommerceSettingsPatch },
  ): Promise<CommerceSettings>;
  invoicingSettings(): Promise<InvoicingSettingsView>;
  updateZatcaProfile(input: Idempotent & { profile: ZatcaProfile }): Promise<InvoicingSettingsView>;
  /** Phase 2 onboarding with the OTP from the Fatoora portal (tax.manage). */
  onboardZatca(
    input: Idempotent & { entityId: string; otp: string },
  ): Promise<InvoicingSettingsView>;
  zatcaSubmissions(query?: { status?: string }): Promise<readonly ZatcaSubmission[]>;
  /** Non-production only: report a signed sample to the Fatoora sandbox. */
  zatcaSandboxCheck(input: {
    entityId: string;
  }): Promise<{ status: string; httpStatus: number; messages: readonly string[] }>;
  zatcaPreview(query: { invoiceId?: Id<"invoice">; orderId?: OrderId }): Promise<ZatcaPreview>;
  /**
   * The invoice as a brand-kit PDF, English or Arabic (RTL). Its payer, a guardian of its
   * athlete or finance staff; anyone else gets not_found. Built per request, never stored.
   */
  invoicePdf(query: { invoiceId: Id<"invoice">; lang: "en" | "ar" }): Promise<InvoiceFile>;

  // console: schools that pay (ACA-783; finance.manage at the academy root)
  /** School billing accounts with their athlete and purchase order counts. */
  adminBillingAccounts(): Promise<readonly SchoolBillingAccount[]>;
  /** Create (no `id`) or update one account; an update carries `version`. */
  saveBillingAccount(
    input: Idempotent & {
      id?: string;
      legalName: string;
      taxNumber?: string | null;
      contactName?: string | null;
      contactEmail?: string | null;
      /** 0 to 120 days; absent: 30 on create, unchanged on update. */
      termsDays?: number;
      currency: string;
      status?: "active" | "archived";
      /** Every part, or null to clear; absent: unchanged. */
      address?: SchoolAddress | null;
      version?: number;
    },
  ): Promise<SchoolBillingAccount>;
  /** The athletes on an account with their shares. */
  billingAccountAthletes(accountId: string): Promise<readonly SchoolAccountAthlete[]>;
  /** Attach an athlete with a share, or change the share starting the same day. */
  attachBillingAccountAthlete(
    input: Idempotent & {
      accountId: string;
      athleteId: Id<"athlete">;
      splitKind: "percent" | "fixed_minor";
      splitValue: number;
      validFrom: IsoDate;
      validTo?: IsoDate | null;
    },
  ): Promise<SchoolAccountAthlete>;
  /** Take an athlete off an account (one share by `validFrom`, or all of them). */
  detachBillingAccountAthlete(
    input: Idempotent & { accountId: string; athleteId: Id<"athlete">; validFrom?: IsoDate | null },
  ): Promise<{ detached: number }>;
  /** An account's purchase orders with what each drew. */
  adminPurchaseOrders(accountId: string): Promise<readonly SchoolPurchaseOrder[]>;
  /** Create (no `purchaseOrderId`) or update a purchase order; the number is unique per account. */
  savePurchaseOrder(
    input: Idempotent & {
      accountId: string;
      purchaseOrderId?: string;
      number: string;
      capMinor?: number | null;
      validFrom: IsoDate;
      validTo?: IsoDate | null;
      status?: "open" | "closed";
      version?: number;
    },
  ): Promise<SchoolPurchaseOrder>;
  /** An account's invoices with what is still due, and its outstanding total. */
  schoolInvoices(accountId: string): Promise<SchoolInvoices>;
  /** Invoice the school: lines before VAT, due after its terms, optionally drawing a purchase order. */
  issueSchoolInvoice(
    input: Idempotent & {
      accountId: string;
      /** The issuing branch (invoicing entity, VAT, numbering). */
      scopeId: string;
      lines: readonly { description: string; quantity: number; unitMinor: number }[];
      purchaseOrderId?: string | null;
      notes?: string | null;
    },
  ): Promise<SchoolInvoice>;
  /** How a charge would divide between the schools and each family; nothing is issued. */
  quoteSchoolSplit(input: SchoolSplitInput): Promise<SchoolSplitQuote>;
  /** Issue a split charge: one invoice per school, a family invoice per athlete for the rest. */
  issueSchoolSplitCharge(
    input: Idempotent &
      SchoolSplitInput & {
        /** The branch that issues the school invoices. */
        scopeId: string;
        familyDueOn?: IsoDate | null;
        purchaseOrders?: readonly { accountId: string; purchaseOrderId: string }[];
      },
  ): Promise<SchoolSplitResult>;
}
