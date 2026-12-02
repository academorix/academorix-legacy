/*
 * commerce wire types. Field-for-field with the @academorix/domain / @academorix/api commerce
 * contract where a type is shared (checked in platform/service-kit/__tests__/contracts.test.ts); ids are public prefixed
 * ids, money is integer minor units + ISO currency, dates are ISO strings.
 */

export interface Money {
  amountMinor: number;
  currency: string;
}

/** Billing day 1 (item 9): a price as the family sees it — VAT included or not, and the VAT part. */
export interface FamilyPriceWire {
  vatIncluded: boolean;
  rateBps: number;
  /** The headline: VAT included when `vatIncluded`, else before VAT. */
  amountMinor: number;
  netMinor: number;
  vatMinor: number;
  /** What the family pays. */
  totalMinor: number;
  currency: string;
}

export interface InvoiceLineWire {
  description: string;
  quantity: number;
  unit: Money;
  total: Money;
  /** Item 9: the VAT part of the line's total. */
  tax: Money;
}

export interface InvoiceWire {
  id: string;
  number: string;
  membershipId: string | null;
  athleteId: string | null;
  payerUserId: string;
  status: string;
  issuedOn: string;
  dueOn: string;
  lines: InvoiceLineWire[];
  subtotal: Money;
  discount: Money;
  tax: Money;
  total: Money;
  /** Derived: total − payments posted to the ledger for this invoice. */
  amountDue: Money;
  paidOn: string | null;
  scopeId: string;
  orderId: string | null;
  issuerEntityId: string | null;
  rateBps: number;
  /**
   * Item 9: this invoice's entity shows family prices with VAT included (`commerce.prices
   * .vatIncluded`): show each line's total with "incl. VAT" and its `tax`; else net plus VAT.
   */
  pricesVatIncluded: boolean;
}

export interface OrderLineWire {
  id: string;
  productId: string | null;
  kind: string;
  description: string;
  variant: string | null;
  athleteId: string | null;
  quantity: number;
  unit: Money;
  discount: Money;
  net: Money;
  tax: Money;
  returnWindowDays: number | null;
}

export interface QuotedLineWire extends OrderLineWire {
  discountLabel: string | null;
}

export interface OrderStatusChangeWire {
  status: string;
  at: string;
  byUserId: string | null;
  note: string | null;
}

export interface OrderWire {
  id: string;
  number: string;
  payerUserId: string;
  scopeId: string;
  status: string;
  lines: OrderLineWire[];
  currency: string;
  subtotal: Money;
  discount: Money;
  tax: Money;
  total: Money;
  /** Derived from the ledger (wallet / card / desk payments, processed refunds). */
  paidFromWallet: Money;
  paidByCard: Money;
  paidAtDesk?: Money;
  refunded: Money;
  discountIds: string[];
  promoCode: string | null;
  invoiceId: string | null;
  createdAt: string;
  createdByUserId: string;
  paidOn: string | null;
  fulfilledOn: string | null;
  history: OrderStatusChangeWire[];
}

export interface OrderViewWire extends OrderWire {
  /** Still refundable: paid − refunds that aren't rejected. */
  refundable: Money;
  timeline: { status: string; state: string; at: string | null }[];
  invoice: InvoiceWire | null;
  can: {
    pay: boolean;
    requestRefund: boolean;
    requestReturn: boolean;
    transitions: string[];
    issueRefund: boolean;
    takePayment: boolean;
  };
}

export interface CreditNoteWire {
  id: string;
  number: string;
  invoiceId: string;
  invoiceNumber: string;
  refundId: string;
  issuedOn: string;
  reason: string;
  net: Money;
  tax: Money;
  total: Money;
  issuerEntityId: string | null;
}

/** N6-7: one way an invoice was paid and what it can still give back. */
export interface RefundWayWire {
  destination: "card" | "wallet" | "cash" | "bank_transfer" | "card_terminal";
  left: Money;
}

/** N6-7: what can go back the way it was paid (`GET /commerce/admin/refunds/as-paid`). */
export interface RefundRouteWire {
  /** Paid on the invoice, less what a card dispute took back. */
  paid: Money;
  /** Paid less every refund that is not rejected or failed. */
  refundable: Money;
  ways: RefundWayWire[];
  /** Where a full refund the way it was paid goes, or why it can't and what is allowed instead. */
  fullRefund: {
    destination: RefundWayWire["destination"] | null;
    problem: string | null;
    alternatives: RefundWayWire[];
  };
}

export interface RefundWire {
  id: string;
  orderId: string | null;
  invoiceId: string | null;
  returnId: string | null;
  payerUserId: string;
  amount: Money;
  destination: string;
  reason: string;
  note: string;
  status: string;
  /** Null when `requestedBy` is `provider` (refunded in Stripe directly). */
  requestedByUserId: string | null;
  requestedBy: string;
  requestedAt: string;
  decidedByUserId: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  processedAt: string | null;
  creditNoteId: string | null;
  /** A failed card refund's debit note (reverses its credit note). */
  debitNoteId: string | null;
  /** How staff settled a failed card refund; null while it waits (or for any other refund). */
  resolution: "reissued_to_wallet" | "closed" | null;
  /** `reissued_to_wallet`: the wallet refund made instead. */
  reissuedRefundId: string | null;
  /**
   * Cash / bank transfer / card terminal refunds are paid out by the academy by hand: `pending`
   * means NO money has moved yet (do not tell the family it is refunded); `paid` records who and when.
   */
  payout: {
    status: "pending" | "paid";
    paidOutBy: string | null;
    paidOutAt: string | null;
    reference: string | null;
  } | null;
}

export interface DebitNoteWire {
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

export interface RefundViewWire extends RefundWire {
  creditNote: CreditNoteWire | null;
  debitNote: DebitNoteWire | null;
  overThreshold: boolean;
  can: { decide: boolean; blocker: string | null };
}

export interface CreditGrantWire {
  id: string;
  payerUserId: string;
  source: string;
  amountMinor: number;
  currency: string;
  grantedAt: string;
  expiresOn: string | null;
  reason: string;
  grantedBy: string | null;
}

export interface WalletGrantWire extends CreditGrantWire {
  remainingMinor: number;
  expired: boolean;
  expiringSoon: boolean;
}

export interface WalletHistoryRowWire {
  id: string;
  at: string;
  kind: string;
  description: string;
  amount: Money;
  balanceAfter: Money;
  source: string | null;
  expiresOn: string | null;
}

export interface WalletViewWire {
  balance: Money;
  usable: Money;
  grants: WalletGrantWire[];
  history: WalletHistoryRowWire[];
}

export interface SavedPaymentMethodWire {
  id: string;
  brand: string;
  last4: string | null;
  expMonth: number | null;
  expYear: number | null;
  isDefault: boolean;
  provider: string;
  providerRef: string;
  autopay: boolean;
  addedAt: string;
}

/**
 * One of the payer's saved cards as the desk sees it (ACA-2442): brand, last 4 and expiry only,
 * never the provider ref. `blocked` says why it can't be charged now (null: it can).
 */
export interface DeskSavedCardWire {
  id: string;
  brand: string;
  last4: string | null;
  expMonth: number | null;
  expYear: number | null;
  isDefault: boolean;
  blocked: "expired" | "saved_elsewhere" | "card_payments_off" | null;
}

/** The saved cards of an order's payer and what a card-on-file charge would take. */
export interface DeskSavedCardsWire {
  orderId: string;
  amountDue: Money;
  cards: DeskSavedCardWire[];
  /** Why no card can be charged for this order at all (card payments off, amount refused); null: fine. */
  blocker: string | null;
}

/** A card-on-file charge started at the desk: the invoice settles when the provider confirms. */
export interface DeskCardChargeWire {
  amount: Money;
  /** The provider's answer: `succeeded` or `processing` (settles on the webhook). */
  status: string;
  brand: string;
  last4: string | null;
}

/**
 * Why the desk cannot take a card-present payment now (Stripe Terminal, ACA-2792 wave h5), the first that applies:
 * the academy's Ops switch is off; it has no Stripe account; Stripe does not offer Terminal in that account's
 * country (today the UAE and Qatar); the account does not take card payments yet; no reader location is set on it.
 */
export type TerminalBlockerWire =
  | "switch_off"
  | "no_account"
  | "not_offered"
  | "account_inactive"
  | "no_location";

/** The card terminal's Stripe location on the academy's account: ids and the desk's name, never a person. */
export interface TerminalLocationWire {
  /** Stripe's location id (`tml_…`), which the staff app's SDK connects a reader at. */
  id: string;
  displayName: string;
  /** ISO 3166 alpha-2. */
  country: string;
}

/** The academy's card terminal (Stripe Terminal) as the desk and the payment settings see it. */
export interface TerminalStatusWire {
  /** True only when `blocker` is null: the desk may take a card-present payment. */
  ready: boolean;
  blocker: TerminalBlockerWire | null;
  /** The academy's Ops switch `peripherals.cardTerminal` (off everywhere until an operator turns it on). */
  academySwitch: boolean;
  /** Stripe offers Terminal in the academy's Stripe account country. */
  offered: boolean;
  /** When the list of countries was checked against Stripe's documents (ISO date). */
  offeredCheckedOn: string;
  /** The country of the academy's Stripe account (ISO alpha-2), or null without one. */
  accountCountry: string | null;
  /** The academy's Stripe account takes card payments. */
  accountActive: boolean;
  /** The reader location on the current account, or null when none is set there. */
  location: TerminalLocationWire | null;
}

/**
 * A connection token for the staff app's Stripe Terminal SDK, minted on the academy's own account and limited to its
 * reader location. Handed to the SDK once; never stored, logged or audited.
 */
export interface TerminalConnectionTokenWire {
  secret: string;
  locationId: string;
}

/**
 * A card-present payment started at the desk: the staff app's Stripe Terminal SDK retrieves it with `clientSecret`,
 * collects the card on the reader (or Tap to Pay) and confirms it. The card never reaches us; the invoice settles when
 * the provider's signed webhook confirms.
 */
export interface TerminalPaymentWire {
  /** Our payment intent id (`pi_…` public id). */
  intentId: string;
  clientSecret: string;
  amount: Money;
  /** The provider's answer, normally `requires_payment_method`. */
  status: string;
}

export interface PaymentResultWire {
  invoice: InvoiceWire;
  fromWallet: Money;
  byCard: Money;
  walletBalance: Money;
  /** The card part: a Stripe PaymentIntent the device confirms; settled by the webhook. */
  paymentIntent: {
    id: string;
    providerRef: string;
    clientSecret: string | null;
    status: string;
    /**
     * The academy's connected account the intent was created ON (direct charge): the device's
     * Stripe SDK must be initialised with it to confirm. Null: the platform account.
     */
    stripeAccountId: string | null;
  } | null;
}

export interface ReturnWire {
  id: string;
  orderId: string;
  lineId: string;
  payerUserId: string;
  itemName: string;
  quantity: number;
  reason: string;
  resolution: string;
  exchangeVariant: string | null;
  note: string;
  status: string;
  requestedAt: string;
  windowEndsOn: string;
  history: { status: string; at: string; byUserId: string | null; note: string | null }[];
  refundId: string | null;
}

export interface DisputeWire {
  id: string;
  providerRef: string;
  orderId: string | null;
  invoiceId: string | null;
  payerUserId: string;
  amount: Money;
  reason: string;
  status: string;
  openedAt: string;
  evidenceDueBy: string;
  evidence: {
    kind: string;
    name: string;
    addedAt: string;
    addedByUserId: string;
    fileId: string | null;
  }[];
  submittedAt: string | null;
  closedAt: string | null;
}

export interface CaseNoteWire {
  at: string;
  byUserId: string;
  body: string;
  internal: boolean;
  /** Files on the note; open each through `GET /files/:fileId/download`. */
  fileIds: string[];
}

export interface CaseOutcomeWire {
  kind: string;
  amount: Money | null;
  summary: string;
}

export interface CaseWire {
  id: string;
  number: string;
  payerUserId: string;
  athleteId: string | null;
  orderId: string | null;
  category: string;
  priority: string;
  subject: string;
  description: string;
  status: string;
  openedAt: string;
  slaDueAt: string;
  assigneeUserId: string | null;
  notes: CaseNoteWire[];
  outcome: CaseOutcomeWire | null;
  resolvedAt: string | null;
}

/** A promotion's session scope: lists empty / ages null = any session. */
export interface DiscountEligibilityWire {
  kinds: string[];
  scopePaths: string[];
  minAge: number | null;
  maxAge: number | null;
  resourceIds: string[];
  coachIds: string[];
  weekdays: number[];
}

export interface DiscountWire {
  id: string;
  name: string;
  code: string | null;
  kind: string;
  value: number;
  currency: string | null;
  appliesTo: string[];
  validFrom: string | null;
  validUntil: string | null;
  maxRedemptions: number | null;
  redemptions: number;
  perPayerLimit: number | null;
  minSubtotalMinor: number;
  active: boolean;
  createdAt: string;
  /** Spec 058 E.35: stacks on the sibling discount, else the larger one applies. */
  stacksWithSibling?: boolean;
  /** Spec 058 E.35: the PAYG sessions it funds (empty lists / nulls = any). */
  sessionEligibility?: DiscountEligibilityWire;
}

export interface InstalmentWire {
  n: number;
  dueOn: string;
  amount: Money;
  status: string;
  paidOn: string | null;
}

export interface PaymentPlanWire {
  id: string;
  payerUserId: string;
  invoiceId: string | null;
  orderId: string | null;
  description: string;
  total: Money;
  instalments: InstalmentWire[];
  autopay: boolean;
  paymentMethodId: string | null;
  status: string;
  createdAt: string;
}

export interface ProductWire {
  id: string;
  kind: string;
  name: string;
  description: string;
  price: Money;
  returnWindowDays: number | null;
  variants: string[];
  sessions: number | null;
  active: boolean;
}

/** A Shop collection as staff see it (ACA-774): its products by id, in the order they show. */
export interface ShopCollectionWire {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  sortOrder: number;
  published: boolean;
  version: number;
  productIds: string[];
  createdAt: string;
  updatedAt: string;
}

/** One product in the family's Shop: no stock, cost or internal flag. */
export interface ShopCatalogueProductWire {
  id: string;
  kind: string;
  name: string;
  description: string | null;
  /** The catalogue price as entered. */
  price: Money;
  /** The same price as the family sees it (VAT included or not), from the offers' pricer. */
  familyPrice: FamilyPriceWire;
  variants: string[];
}

/** `GET /commerce/shop/catalogue`: published collections with their active products, in order. */
export interface ShopCatalogueWire {
  collections: {
    id: string;
    name: string;
    slug: string;
    description: string | null;
    products: ShopCatalogueProductWire[];
  }[];
}

/**
 * Why a Shop stock level changed (ACA-774). `sold` / `returned` come from orders; `issued` is kit
 * handed out at registration and `issue_reversed` its compensating movement when the registration
 * is declined or withdrawn (ACA-1912).
 */
export type ShopStockReason =
  | "received"
  | "adjusted"
  | "counted"
  | "transfer_in"
  | "transfer_out"
  | "sold"
  | "returned"
  | "issued"
  | "issue_reversed";

/** One product (and size) at one node: how many are on the shelf (staff only). */
export interface ShopStockLevelWire {
  productId: string;
  productName: string;
  /** The size; null for a product without sizes. */
  variant: string | null;
  scopeId: string;
  scopeName: string | null;
  onHand: number;
  /** "Running low" at or below this many; null when not set. */
  lowAt: number | null;
  low: boolean;
  version: number;
  updatedAt: string;
}

/** One movement in the stock history (append-only). */
export interface ShopStockMovementWire {
  id: string;
  productId: string;
  variant: string | null;
  scopeId: string;
  reason: ShopStockReason;
  /** Signed: what the movement added (positive) or took (negative). */
  delta: number;
  onHandAfter: number;
  /** Both halves of a transfer carry the same id. */
  transferId: string | null;
  orderId: string | null;
  /** The stocktake a `counted` movement was posted from (ACA-776); null otherwise. */
  stocktakeId: string | null;
  /** The registration kit was handed out for (`issued` / `issue_reversed`, ACA-1912); null otherwise. */
  registrationId: string | null;
  /** The member the kit was handed to, when the registration named one; null otherwise. */
  athleteId: string | null;
  /** The `issued` movement an `issue_reversed` movement compensates; null otherwise. */
  reversesId: string | null;
  note: string | null;
  /** The staff member who recorded it; null for a system job. */
  byUserId: string | null;
  createdAt: string;
}

/** Where a Shop stocktake is (ACA-776): counting, posted to the shelf, or cancelled. */
export type ShopStocktakeStatus = "open" | "posted" | "cancelled";

/** A whole-branch count of kit stock (staff only). */
export interface ShopStocktakeWire {
  id: string;
  scopeId: string;
  scopeName: string | null;
  status: ShopStocktakeStatus;
  note: string | null;
  /** Products (and sizes) on the sheet. */
  lineCount: number;
  /** Lines with a count recorded. */
  countedCount: number;
  /** Items the counted lines differ from the shelf they were opened against, summed unsigned. */
  varianceUnits: number;
  openedByUserId: string | null;
  openedAt: string;
  /** Who posted or cancelled it, and when; null while open. */
  closedByUserId: string | null;
  closedAt: string | null;
  version: number;
}

/** One product (and size) on a stocktake sheet. */
export interface ShopStocktakeLineWire {
  productId: string;
  productName: string;
  /** The size; null for a product without sizes. */
  variant: string | null;
  /** The shelf when the stocktake was opened. */
  expected: number;
  /** What was counted; null until counted. */
  counted: number | null;
  /** counted − expected; null until counted. */
  variance: number | null;
  /** The change posting made to the shelf; null until posted (or when not counted). */
  postedDelta: number | null;
  countedAt: string | null;
}

/** A stocktake with its sheet. */
export interface ShopStocktakeDetailWire {
  stocktake: ShopStocktakeWire;
  lines: ShopStocktakeLineWire[];
}

/**
 * One line of kit handed out from stock at registration (ACA-1912): the `issued` movement on the
 * one stock ledger, read back for the registration it was handed out for. Staff only.
 */
export interface RegistrationKitLineWire {
  /** The `issued` movement (ssm_…). */
  movementId: string;
  registrationId: string;
  /** The member the kit was handed to; null when the registration named no athlete yet. */
  athleteId: string | null;
  productId: string;
  productName: string;
  /** The size; null for a product without sizes. */
  variant: string | null;
  /** The node (branch) whose shelf it came from. */
  scopeId: string;
  /** How many were handed out (a positive whole number). */
  quantity: number;
  byUserId: string | null;
  issuedAt: string;
  /** The compensating `issue_reversed` movement; null while the kit is still handed out. */
  reversalMovementId: string | null;
  reversedAt: string | null;
}

export interface MembershipWire {
  id: string;
  athleteId: string;
  payerUserId: string;
  planName: string;
  price: Money;
  cadence: string;
  status: string;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  nextBillOn: string | null;
  siblingDiscountBps: number;
  /**
   * Billing day 1 (D1): on the answer that starts a membership, how its first cycle was worked out
   * (calendar-month plans starting after the 1st pay the rest of the month). Absent elsewhere.
   */
  firstCycle?: FirstCycleWire;
}

/** D1: a first, partial cycle — days paid of the cycle, price and sessions, and the working. */
export interface FirstCycleWire {
  periodStart: string;
  periodEnd: string;
  nextBillOn: string;
  days: number;
  ofDays: number;
  prorated: boolean;
  /** The plan's price for the period (before discounts), and the full cycle's. */
  priceMinor: number;
  ofPriceMinor: number;
  /** Fixed-cycle or weekly-frequency sessions granted for the period, and a full cycle's (null = none). */
  sessions: number | null;
  ofSessions: number | null;
  /** "18 of 30 days: 5 of 8 sessions". */
  working: string;
}

export interface BulkResultWire {
  ok: string[];
  failed: { id: string; message: string }[];
}

export interface LedgerSummaryWire {
  currency: string;
  accounts: { account: string; balance: Money }[];
  /** Sum of every account — always 0 (checked by the database at commit). */
  net: Money;
  transactions: number;
}

export interface TaxRegimeWire {
  country: string;
  name: string;
  rateBps: number;
  taxNumberLabel: string;
  eInvoicing: string | null;
}

export interface ZatcaPreviewWire {
  ready: boolean;
  missing: string[];
  /** ZatcaInvoiceData (UBL fields + QR TLV); null when the issuer isn't a KSA entity. */
  data: ZatcaDataWire | null;
}

export interface ZatcaDataWire {
  uuid: string;
  number: string;
  kind: string;
  typeCode: number;
  transactionCode: string;
  issueDate: string;
  issueTime: string;
  icv: number;
  previousInvoiceHash: string;
  currency: string;
  seller: ZatcaPartyWire;
  buyer: ZatcaPartyWire | null;
  billingReference: { invoiceNumber: string; reason: string } | null;
  lines: {
    id: number;
    name: string;
    quantity: number;
    unitPrice: string;
    netAmount: string;
    vatRate: string;
    vatAmount: string;
    vatCategory: string;
  }[];
  totals: { net: string; vat: string; total: string };
  qr: string;
}

export interface ZatcaPartyWire {
  name: string;
  vatNumber: string | null;
  crNumber: string | null;
  address: {
    street: string;
    buildingNumber: string;
    district: string;
    city: string;
    postalCode: string;
    country: string;
    additionalNumber?: string;
  } | null;
}

export interface CommerceSettingsWire {
  currency: string;
  refundApprovalThreshold: Money;
  sibling: { secondChildBps: number; thirdPlusBps: number };
  freeze: {
    minDays: number;
    maxDays: number;
    maxDaysPerYear: number;
    noticeDays: number;
  };
  dunning: {
    reminderDays: number[];
    retryDays: number[];
    /**
     * Read-only (review M4): the suspension day is `graceDays`, the one renewal grace setting.
     * Shown here for the dunning schedule; a patch never writes it.
     */
    suspendAfterDays: number;
    /** Spec 057 V.25: autopay heads-up this many days before the first card charge (1–14). */
    autopayNoticeDays?: number;
  };
  /**
   * Billing day 1 (item 10, review M4): `commerce.dunning.graceDays` — days after the due date
   * that reminders give as "Pay by" and on which an unpaid membership is suspended (0–60).
   */
  graceDays: number;
  prorateFirstPeriod: boolean;
  maxInstalments: number;
  makeUpCreditExpiryDays: number | null;
  /** Days an issued invoice is due after issue. */
  invoiceDueDays: number;
  numbering: { invoicePrefix: string; creditNotePrefix: string; orderPrefix: string };
  /** Spec 058 E.44: suggest a cheaper plan or pack from attendance. Off by default. */
  planRecommendations: boolean;
  /**
   * FX decision D-2: the currency reports convert into (ISO 4217); null = `currency`. Each
   * invoice / payment freezes its rate at transaction time, so a change applies from then on.
   */
  reportingCurrency: string | null;
  /** `instalments: false` — instalment plans are not available yet: hide the option (money audit J-L4). */
  can: { edit: boolean; instalments?: boolean };
}

/**
 * `PATCH /commerce/admin/settings` (review M4): every field but `can`; the dunning policy without
 * `suspendAfterDays` — the suspension day is `graceDays`.
 */
export type CommerceSettingsPatch = Partial<Omit<CommerceSettingsWire, "can" | "dunning">> & {
  dunning?: Omit<CommerceSettingsWire["dunning"], "suspendAfterDays">;
};

// --- pilot billing (api-billing.ts) ---------------------------------------------------------------

export interface PayerRefWire {
  userId: string;
  name: string;
  email: string;
}

/** A membership, field-for-field with the contract's `Membership` (plus the price it bills). */
export interface MembershipContractWire extends MembershipWire {
  planId: string;
  cancelAtPeriodEnd: boolean;
  pausedAt: string | null;
}

export interface MembershipPlanWire {
  id: string;
  name: string;
  cadence: string;
  price: Money;
  teamId: string | null;
  description: string;
}

export interface MembershipBoardRowWire {
  membership: MembershipContractWire;
  plan: { id: string; name: string; cadence: string; price: Money; teamId: string | null };
  athlete: { id: string; name: string };
  teamName: string | null;
  branchName: string | null;
  payer: PayerRefWire;
  renewalOn: string | null;
  balance: Money | null;
  pendingPlan: { id: string; name: string } | null;
  can: {
    pause: boolean;
    resume: boolean;
    cancel: boolean;
    changePlan: boolean;
    /** Spec 058 E.37: freeze dates or pause for an injury (the desk). */
    freeze: boolean;
  };
}

export interface MembershipsBoardWire {
  rows: MembershipBoardRowWire[];
  plans: { id: string; name: string; cadence: string; price: Money; teamId: string | null }[];
  can: { manage: boolean };
}

/** An invoice as a file: `content` is the base64 of the PDF (the console saves it, the app shares it). */
export interface InvoiceFileWire {
  filename: string;
  contentType: "application/pdf";
  content: string;
}

export interface AdminInvoiceRowWire extends InvoiceWire {
  athleteName: string;
  payerName: string;
  teamName: string | null;
  notes: string | null;
  voidReason: string | null;
  remindedAt: string | null;
  /**
   * The invoice is the academy's walk-in payer's (front-desk sales settled at the desk): the
   * console shows it as a walk-in sale, never as a customer's invoice (backlog CN-21a).
   */
  walkIn: boolean;
  /**
   * The caller may decide on this invoice: void it, credit its balance or remind its payer
   * (`finance.manage` at the invoice's scope, and billing not paused). The desk records payments
   * but never decides. Each action keeps its own status rule (CN-21, ACA-673).
   */
  canDecide: boolean;
  /**
   * New billing is paused at this academy now (read-only or suspended): no reminder, void or
   * credit goes out, and a one-off invoice only under `commerce.invoices.raiseWhilePaused`.
   * Payments are still taken (CN-21, ACA-673).
   */
  billingPaused: boolean;
}

/** The commerce half of the family home (`GET /family` = people's half + this). */
export interface FamilyBillingWire {
  /** `youPay`: the caller is this membership's payer (else billing is read-only for them). */
  memberships: (MembershipContractWire & { plan: MembershipPlanWire; youPay: boolean })[];
  openInvoices: InvoiceWire[];
  paymentMethods: SavedPaymentMethodWire[];
}

/** A SetupIntent for the device's card sheet, on the academy's connected account once it is active. */
export interface CardSetupWire {
  provider: "stripe" | "fake";
  setupIntentRef: string;
  clientSecret: string;
  customerRef: string;
  /** The Stripe account the SetupIntent (and the saved card) lives ON; null: the platform. */
  stripeAccountId: string | null;
}

/** An athlete on a school billing account with the school's share (ACA-783). */
export interface BillingAccountAthleteWire {
  athleteId: string;
  /** `percent` (a whole percent, 1 to 100) or `fixed_minor` (an integer in minor units). */
  splitKind: "percent" | "fixed_minor";
  splitValue: number;
  validFrom: string;
  validTo: string | null;
}

/** A school's postal address on its invoices (every part present). */
export interface SchoolAddressWire {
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
 * A school billing account as finance staff see it (ACA-783). The contact is a person at the
 * school, not a user: personal data, shown to `finance.manage` staff only.
 */
export interface BillingAccountWire {
  id: string;
  kind: "school";
  legalName: string;
  taxNumber: string | null;
  contactName: string | null;
  contactEmail: string | null;
  termsDays: number;
  currency: string;
  status: "active" | "archived";
  address: SchoolAddressWire | null;
  version: number;
  athleteCount: number;
  purchaseOrderCount: number;
  createdAt: string;
  updatedAt: string;
}

/**
 * A purchase order under an account. `capMinor` (VAT included) is a hard cap; `drawnMinor` is the
 * total of its invoices that are not void, `remainingMinor` what is left (null: no limit).
 */
export interface PurchaseOrderWire {
  id: string;
  accountId: string;
  number: string;
  capMinor: number | null;
  drawnMinor: number;
  remainingMinor: number | null;
  validFrom: string;
  validTo: string | null;
  status: "open" | "closed";
  version: number;
  createdAt: string;
  updatedAt: string;
}

/** One school invoice on an account's record (ACA-783): an ordinary invoice billed to the school. */
export interface SchoolInvoiceWire {
  invoiceId: string;
  number: string;
  /** `direct`: lines typed for the school; `split`: the school's shares of a split charge. */
  kind: "direct" | "split";
  status: string;
  issuedOn: string;
  dueOn: string;
  total: Money;
  amountDue: Money;
  purchaseOrderId: string | null;
  purchaseOrderNumber: string | null;
  /** Athletes covered by a split invoice (0 for a direct one). */
  athleteCount: number;
}

/** One athlete's part of a split charge, as quoted or issued (integer minor units, before VAT). */
export interface SchoolSplitAthleteWire {
  athleteId: string;
  athleteName: string;
  charge: Money;
  shares: {
    accountId: string;
    accountName: string;
    splitKind: "percent" | "fixed_minor";
    splitValue: number;
    share: Money;
  }[];
  family: Money;
  /** Whether a payer is known for the family's part (none needed when it is zero). */
  payerKnown: boolean;
}

/** `quoteSchoolSplit`: how a charge divides, per athlete and per account (before VAT). */
export interface SchoolSplitQuoteWire {
  athletes: SchoolSplitAthleteWire[];
  accounts: { accountId: string; accountName: string; athleteCount: number; total: Money }[];
  family: Money;
}

/** `issueSchoolSplitCharge`: the invoices it issued. */
export interface SchoolSplitResultWire {
  schoolInvoices: { accountId: string; invoiceId: string; number: string; total: Money }[];
  familyInvoices: { athleteId: string; invoiceId: string; number: string; total: Money }[];
}
