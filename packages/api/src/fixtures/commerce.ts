import { roleCan } from "@academorix/iam";
/**
 * The fixture adapter's Commerce module: wallet (double-entry ledger + credit grants),
 * saved cards, orders, split payments, refunds with approval + credit notes, kit
 * returns, chargeback disputes, resolution cases, discounts / promo codes, payment
 * plans, dunning and invoicing & tax settings (VAT per entity, ZATCA data model).
 *
 * It enforces what `academorix/revenue` + `platform/payments` will: balances are only
 * ever derived from the ledger, refunds never exceed what was paid, approvals are
 * four-eyes, every write is idempotent, and families only see their household.
 */
import {
  allocateCredit,
  allocateDiscount,
  amountPaid,
  buildZatcaInvoice,
  canTransitionCase,
  canTransitionDispute,
  canTransitionOrder,
  canTransitionReturn,
  cardPaymentEntries,
  deskPaymentEntries,
  caseSla,
  caseSlaDue,
  caseTransitionBlocker,
  checkRefundAmount,
  checkWalletAdjustment,
  computeTax,
  creditExpiryEntries,
  creditGrantEntries,
  creditNoteSplit,
  DEFAULT_DUNNING_POLICY,
  DEFAULT_FREEZE_POLICY,
  DEFAULT_REFUND_APPROVAL_THRESHOLD_MINOR,
  DEFAULT_SIBLING_RULE,
  defaultCasePriority,
  discountAmount,
  discountBlocker,
  disputeDeadline,
  disputeSubmitBlocker,
  dunningState,
  extendForFreeze,
  freezeBlocker,
  freezeDays,
  grantsRemaining,
  grantsToExpire,
  invoiceIssuedEntries,
  invoiceVoidBlocker,
  invoiceVoidEntries,
  MANUAL_PAYMENT_METHODS,
  manualPaymentEntries,
  isCardExpired,
  maskTaxNumber,
  MANUAL_ORDER_TRANSITIONS,
  nextCaseStatuses,
  nextOrderStatuses,
  nextReturnStatuses,
  normalizePromoCode,
  orderTimeline,
  postTransaction,
  prorate,
  RECOMMENDED_EVIDENCE,
  refreshPlan,
  refundDecidedIntent,
  refundDecisionBlocker,
  refundEntries,
  refundNeedsApproval,
  refundRequestedIntent,
  refundableMinor,
  resolveInvoiceIssuer,
  returnBlocker,
  returnUpdatedIntent,
  returnWindowEnd,
  caseUpdatedIntent,
  orderUpdatedIntent,
  scheduleInstalments,
  siblingDiscountBps,
  bpsOf,
  statusAfterRefund,
  taxRegimeFor,
  transitionOrder,
  trialBalance,
  usableCredit,
  validateCardSetup,
  validateDiscount,
  walletBalance,
  walletCreditIntent,
  walletPaymentEntries,
  withDefault,
  zatcaReadiness,
  notificationIntent,
  type BusinessEntity,
  type CaseId,
  type CommercePermission,
  type CreditGrant,
  type CreditGrantId,
  type CreditNote,
  type CreditSource,
  type Discount,
  type DiscountId,
  type Dispute,
  type DisputeId,
  type GrantAllocation,
  type Id,
  type Invoice,
  type Iso,
  type IsoDate,
  type LedgerAccount,
  type LedgerEntry,
  type LedgerTransaction,
  type LedgerTxnKind,
  type MembershipFreeze,
  type Money,
  type NotificationIntent,
  type Order,
  type OrderId,
  type OrderKind,
  type OrderLine,
  type OrderLineId,
  type OrderStatus,
  type PaymentPlan,
  type PaymentPlanId,
  type Product,
  type ProductId,
  type Refund,
  type RefundDestination,
  type RefundId,
  type RefundReason,
  type ResolutionCase,
  type ReturnId,
  type ReturnRequest,
  type ReturnStatus,
  type Role,
  type SavedPaymentMethod,
  type TaxRegime,
  type User,
  type ZatcaParty,
} from "@academorix/domain";

import { CONSOLE_ROLES, type AdminInvoiceRow } from "../client";
import type {
  AdminOrderRow,
  CaseView,
  CommerceApi,
  CommerceBulkResult,
  CommerceSettings,
  ConnectStatus,
  DisputeView,
  DunningRow,
  InvoicingSettingsView,
  IssuerView,
  OrderDraft,
  OrderLineView,
  OrderQuote,
  OrderRow,
  OrderView,
  PayerOption,
  PayerRef,
  PaymentPlanView,
  RefundView,
  ReturnView,
  WalletActivityRow,
  WalletHistoryRow,
  WalletRow,
  WalletView,
  ZatcaProfile,
} from "../commerce";
import { ApiError } from "../errors";
import type { World } from "./world";
import { auditSnapshot, type RecordAudit } from "./audit";

export interface CommerceModuleContext {
  /** Records an audit event for a write (see fixtures/audit.ts). Optional so modules test alone. */
  recordAudit?: RecordAudit;
  world: World;
  now: () => Date;
  currentUser: () => User;
  run: <T>(fn: () => T) => Promise<T>;
  idempotent: <T>(method: string, key: string, fn: () => T) => Promise<T>;
  childIds: (u: User) => Set<string>;
  /** The notification center's `emit` (late-bound); commerce only emits intents. */
  emit: (intent: NotificationIntent) => void;
  /**
   * The account's business entities — the settings module's store, shared by reference so
   * `invoicingEntityFor` always sees the current entities (one store, no mirror).
   */
  entities: BusinessEntity[];
}

const DAY = 86_400_000;
const MAX_BULK = 200;

export function commerceModule(ctx: CommerceModuleContext) {
  const { world, now, currentUser, run, idempotent } = ctx;
  const t0 = world.now.getTime();
  const seedAt = (days: number, hour = 10): Iso =>
    new Date(Math.floor((t0 + days * DAY) / DAY) * DAY + hour * 3_600_000).toISOString();
  const today = (): IsoDate => now().toISOString().slice(0, 10);
  const nowIso = (): Iso => now().toISOString();
  const bad = (why: string) => new ApiError("failed_precondition", why);
  const invalid = (why: string) => new ApiError("invalid_argument", why);
  const notFound = (what: string) => new ApiError("not_found", `${what} not found`);
  // --- audit: money writes are recorded with the financial retention class ---------
  const audit = (input: Parameters<RecordAudit>[0]) => void ctx.recordAudit?.(input);
  const auditRefundTarget = (r: Refund) => ({
    type: "refund" as const,
    id: r.id,
    label: null,
    parent: r.orderId
      ? { type: "order" as const, id: r.orderId }
      : r.invoiceId
        ? { type: "invoice" as const, id: r.invoiceId }
        : null,
  });
  const money = (amountMinor: number, currency: string): Money => ({ amountMinor, currency });
  const reporting = world.tenant.reportingCurrency;
  let seq = 0;
  const nid = <P extends string>(prefix: P) =>
    `${prefix}_${(++seq).toString(36).padStart(4, "0")}` as `${P}_${string}`;

  // --- state ------------------------------------------------------------------------------------
  const { entities } = ctx;
  const zatca = new Map<string, ZatcaProfile>([
    [
      "ent_aquatics_ksa",
      {
        entityId: "ent_aquatics_ksa",
        enabled: true,
        defaultKind: "simplified",
        address: {
          street: "King Fahd Rd",
          buildingNumber: "7421",
          district: "Al Olaya",
          city: "Riyadh",
          postalCode: "12214",
          country: "SA",
        },
        invoicePrefix: "EAA",
        nextIcv: 1,
        onboarding: "compliance_csid",
      },
    ],
  ]);
  const products: Product[] = [];
  const orders: Order[] = [];
  const refunds: Refund[] = [];
  const creditNotes: CreditNote[] = [];
  const returns: ReturnRequest[] = [];
  const disputes: Dispute[] = [];
  const cases: ResolutionCase[] = [];
  const txns: LedgerTransaction[] = [];
  const grants: CreditGrant[] = [];
  const discounts: Discount[] = [];
  const redemptions: { discountId: DiscountId; payerUserId: string }[] = [];
  const plans: PaymentPlan[] = [];
  const freezes: MembershipFreeze[] = [];
  const invoiceOrder = new Map<string, OrderId>();
  const postedInvoices = new Set<string>();
  const settings: Omit<CommerceSettings, "can"> = {
    currency: reporting,
    refundApprovalThreshold: money(DEFAULT_REFUND_APPROVAL_THRESHOLD_MINOR, reporting),
    sibling: { ...DEFAULT_SIBLING_RULE },
    freeze: { ...DEFAULT_FREEZE_POLICY },
    dunning: {
      ...DEFAULT_DUNNING_POLICY,
      reminderDays: [...DEFAULT_DUNNING_POLICY.reminderDays],
      retryDays: [...DEFAULT_DUNNING_POLICY.retryDays],
    },
    prorateFirstPeriod: true,
    maxInstalments: 6,
    makeUpCreditExpiryDays: 90,
  };
  const numbering = { invoicePrefix: "ESA", creditNotePrefix: "CN", orderPrefix: "ORD" };
  let orderNo = 2000;
  let creditNoteNo = 300;
  let caseNo = 500;

  // --- people & permissions ---------------------------------------------------------------------
  const userOr404 = (id: string) => {
    const u = world.users.find((x) => x.id === id);
    if (!u) throw notFound("Person");
    return u;
  };
  const nameOf = (id: string | null) => {
    if (!id) return "";
    const u = world.users.find((x) => x.id === id);
    return u ? `${u.firstName} ${u.lastName}` : "Unknown";
  };
  const payerRef = (id: string): PayerRef => {
    const u = world.users.find((x) => x.id === id);
    return { userId: id as Id<"user">, name: nameOf(id), email: u?.email ?? "" };
  };
  const athleteName = (id: string | null) => {
    const a = id ? world.athletes.find((x) => x.id === id) : null;
    return a ? `${a.firstName} ${a.lastName}` : null;
  };
  const childrenOf = (userId: string) =>
    [...new Set(world.guardians.filter((g) => g.userId === userId).map((g) => g.athleteId))].sort();
  const roleOf = (u: User): Role | null => {
    const r = world.consoleRoles.get(u.id) ?? null;
    return r && (CONSOLE_ROLES as readonly string[]).includes(r) ? r : null;
  };
  const can = (u: User, p: CommercePermission) => roleCan(roleOf(u), p);
  const need = (u: User, p: CommercePermission, what: string) => {
    if (!roleOf(u)) throw new ApiError("permission_denied", "This account has no console access");
    if (!can(u, p)) throw new ApiError("permission_denied", `Your role can't ${what}`);
  };
  const household = (u: User) => ctx.childIds(u);
  const seesOrder = (u: User, o: Order) =>
    o.payerUserId === u.id || o.lines.some((l) => l.athleteId && household(u).has(l.athleteId));
  const emit = (i: NotificationIntent) => {
    try {
      ctx.emit(i);
    } catch {
      // Notifications are best-effort; a delivery problem never fails a money write.
    }
  };

  // --- scopes, issuer, currency -----------------------------------------------------------------
  const scopeOf = (id: string) => world.scopes.find((s) => s.id === id) ?? null;
  const ancestorsOf = (id: string): Id<"scope">[] => {
    const out: Id<"scope">[] = [];
    let cur = scopeOf(id)?.parentId ?? null;
    while (cur) {
      out.push(cur);
      cur = scopeOf(cur)?.parentId ?? null;
    }
    return out;
  };
  const regionFor = (scopeId: string) => {
    const b =
      world.branches.find((x) => x.scopeId === scopeId) ??
      world.branches.find((x) => ancestorsOf(x.scopeId).includes(scopeId as Id<"scope">)) ??
      world.branches.find((x) => ancestorsOf(scopeId).includes(x.scopeId));
    return world.regions.find((r) => r.id === b?.regionId) ?? world.regions[0]!;
  };
  const issuerFor = (scopeId: string) =>
    resolveInvoiceIssuer(scopeId as Id<"scope">, ancestorsOf(scopeId), entities);
  const issuerView = (scopeId: string): IssuerView | null => {
    const i = issuerFor(scopeId);
    return i
      ? {
          entityId: i.entity.id,
          legalName: i.entity.legalName,
          country: i.entity.country,
          regime: i.regime,
          vatNumberMasked: maskTaxNumber(i.entity.vatNumber),
          inheritedFrom: i.inheritedFrom,
          missing: i.missing,
        }
      : null;
  };
  const taxFor = (scopeId: string): { currency: string; rateBps: number; regime: TaxRegime } => {
    const region = regionFor(scopeId);
    const issuer = issuerFor(scopeId);
    const regime = issuer?.regime ?? taxRegimeFor(region.countries[0] ?? "");
    return { currency: region.currency, rateBps: issuer ? regime.rateBps : region.taxBps, regime };
  };
  const defaultScopeFor = (payerUserId: string): Id<"scope"> => {
    for (const a of childrenOf(payerUserId)) {
      const en = world.enrollments.find((e) => e.athleteId === a && e.endedOn === null);
      const team = en ? world.teams.find((t) => t.id === en.teamId) : null;
      if (team) return team.branchScopeId;
    }
    return "scp_org_sport";
  };

  // --- ledger -----------------------------------------------------------------------------------
  let txnSeq = 0;
  function post(
    kind: LedgerTxnKind,
    entries: LedgerEntry[],
    at: Iso,
    memo: string,
    ref: LedgerTransaction["ref"],
    extra: {
      allocations?: GrantAllocation[];
      actorUserId?: Id<"user"> | null;
      /** Branch cost centre (finance-ops postings). */
      costCentre?: string | null;
    } = {},
  ): LedgerTransaction {
    const t = postTransaction({
      id: `ltx_${(++txnSeq).toString().padStart(5, "0")}`,
      at,
      kind,
      memo,
      entries,
      ref,
      allocations: extra.allocations ?? [],
      actorUserId: extra.actorUserId ?? null,
      ...(extra.costCentre !== undefined ? { costCentre: extra.costCentre } : {}),
    });
    txns.push(t);
    if (ref?.invoiceId && (kind === "card_payment" || kind === "wallet_payment"))
      paidPosted.set(
        ref.invoiceId,
        (paidPosted.get(ref.invoiceId) ?? 0) -
          t.entries
            .filter((e) => e.account.startsWith("receivable:"))
            .reduce((x, e) => x + e.amountMinor, 0),
      );
    return t;
  }
  const invoiceNet = (i: Invoice) => i.subtotal.amountMinor - i.discount.amountMinor;
  /** Payments posted per invoice (receivable credits), maintained by `post`. */
  const paidPosted = new Map<string, number>();
  const postedPayments = (invoiceId: string) => paidPosted.get(invoiceId) ?? 0;

  /**
   * Keep the ledger in step with invoices raised or paid by other modules (membership
   * billing, `createAthlete`, `payInvoice`): post each issue once, and any card payment
   * the invoice shows but the ledger doesn't yet.
   */
  function syncInvoices() {
    for (const i of world.invoices) {
      if (i.status === "void") continue;
      const at = `${i.issuedOn}T08:00:00.000Z`;
      if (!postedInvoices.has(i.id)) {
        postedInvoices.add(i.id);
        if (i.total.amountMinor > 0)
          post(
            "invoice_issued",
            invoiceIssuedEntries(i.payerUserId, invoiceNet(i), i.tax.amountMinor, i.total.currency),
            at,
            `Invoice ${i.number}`,
            {
              invoiceId: i.id,
            },
          );
      }
      const paid = i.total.amountMinor - i.amountDue.amountMinor;
      const gap = paid - postedPayments(i.id);
      if (gap > 0)
        post(
          "card_payment",
          cardPaymentEntries(i.payerUserId, gap, i.total.currency),
          i.paidOn ? `${i.paidOn}T09:00:00.000Z` : nowIso(),
          `Card payment · ${i.number}`,
          {
            invoiceId: i.id,
          },
        );
    }
  }

  const remaining = (payerUserId: string, currency: string, on: IsoDate = today()) =>
    grantsRemaining(
      grants.filter((g) => g.payerUserId === payerUserId && g.currency === currency),
      txns,
      on,
    );

  /** Post breakage for credit whose expiry has passed. */
  function expireCredit(on: IsoDate = today()) {
    const byPayer = new Set(grants.map((g) => `${g.payerUserId}|${g.currency}`));
    for (const key of byPayer) {
      const [payer, currency] = key.split("|") as [string, string];
      for (const g of grantsToExpire(remaining(payer, currency, on)))
        post(
          "credit_expiry",
          creditExpiryEntries(payer, g.remainingMinor, currency),
          `${g.expiresOn}T23:59:59.000Z`,
          `Credit expired · ${g.reason}`,
          { grantId: g.id },
          {
            allocations: [{ grantId: g.id, amountMinor: g.remainingMinor }],
          },
        );
    }
  }

  function sync() {
    syncInvoices();
    expireCredit();
  }

  function grantCredit(input: {
    payerUserId: string;
    amountMinor: number;
    currency: string;
    source: CreditSource;
    reason: string;
    expiresOn: IsoDate | null;
    actor: Id<"user"> | null;
    at: Iso;
    /** Refund credit is posted by the refund itself. */
    ledger?: boolean;
  }): CreditGrant {
    const g: CreditGrant = {
      id: nid("wcg") as CreditGrantId,
      payerUserId: input.payerUserId as Id<"user">,
      source: input.source,
      amountMinor: input.amountMinor,
      currency: input.currency,
      grantedAt: input.at,
      expiresOn: input.expiresOn,
      reason: input.reason,
      grantedBy: input.actor,
    };
    grants.push(g);
    if (input.ledger !== false)
      post(
        input.source === "manual_adjustment" ? "wallet_adjustment" : "credit_grant",
        creditGrantEntries(
          input.payerUserId,
          input.amountMinor,
          input.currency,
          input.source === "manual_adjustment" ? "adjustments" : "promotions",
        ),
        input.at,
        input.reason,
        { grantId: g.id },
        { actorUserId: input.actor },
      );
    return g;
  }

  // --- invoices & payments ----------------------------------------------------------------------
  const nextInvoiceNumber = () => {
    const last = Math.max(
      0,
      ...world.invoices.map((i) => Number(i.number.replace(/\D/g, "")) || 0),
    );
    return last + 1;
  };

  function issueInvoice(o: Order, at: Iso): Invoice {
    const n = nextInvoiceNumber();
    const firstAthlete = (o.lines.find((l) => l.athleteId)?.athleteId ??
      childrenOf(o.payerUserId)[0] ??
      "ath_unknown") as Id<"athlete">;
    const inv: Invoice = {
      id: `inv_${n}` as Id<"invoice">,
      number: `${numbering.invoicePrefix}-${n}`,
      membershipId: null,
      athleteId: firstAthlete,
      payerUserId: o.payerUserId,
      status: "issued",
      issuedOn: at.slice(0, 10),
      dueOn: new Date(Date.parse(at) + 7 * DAY).toISOString().slice(0, 10),
      lines: o.lines.map((l) => ({
        description: l.description + (l.variant ? ` (${l.variant})` : ""),
        quantity: l.quantity,
        unit: l.unit,
        total: money(l.net.amountMinor + l.tax.amountMinor, o.currency),
      })),
      subtotal: o.subtotal,
      discount: o.discount,
      tax: o.tax,
      total: o.total,
      amountDue: o.total,
      paidOn: null,
    };
    world.invoices.push(inv);
    invoiceOrder.set(inv.id, o.id);
    syncInvoices();
    emit(
      notificationIntent("payments", "invoice_issued", {
        dedupeKey: `invoice_issued:${inv.id}`,
        recipientUserId: o.payerUserId,
        title: `Invoice ${inv.number}`,
        body: `${o.lines[0]?.description ?? "Your order"} — due ${inv.dueOn}.`,
        createdAt: at,
        data: {
          invoiceId: inv.id,
          amountMinor: inv.total.amountMinor,
          currency: inv.total.currency,
          dueOn: inv.dueOn,
        },
      }),
    );
    return inv;
  }

  const methodsOf = (userId: string) =>
    (world.paymentMethods.get(userId) ?? []) as SavedPaymentMethod[];

  /** Pay an invoice: wallet credit first (up to walletMinor), the rest by card. */
  function settle(inv: Invoice, walletMinor: number, paymentMethodId: string | null, at: Iso) {
    if (!["issued", "overdue", "partially_paid"].includes(inv.status))
      throw bad("This invoice is not payable");
    const due = inv.amountDue.amountMinor;
    const cur = inv.total.currency;
    if (!Number.isSafeInteger(walletMinor) || walletMinor < 0)
      throw invalid("Wallet amount must be whole minor units ≥ 0");
    if (walletMinor > due) throw invalid("That's more credit than the amount due");
    const usable = usableCredit(remaining(inv.payerUserId, cur, at.slice(0, 10)));
    if (walletMinor > usable) throw bad("Not enough wallet credit");
    const card = due - walletMinor;
    if (card > 0) {
      if (!paymentMethodId) throw invalid("Choose a card for the rest");
      const pm = methodsOf(inv.payerUserId).find((p) => p.id === paymentMethodId);
      if (!pm) throw invalid("Unknown payment method");
      if (isCardExpired(pm, at.slice(0, 10))) throw bad("This card has expired — choose another");
    }
    if (walletMinor > 0)
      post(
        "wallet_payment",
        walletPaymentEntries(inv.payerUserId, walletMinor, cur),
        at,
        `Wallet credit · ${inv.number}`,
        { invoiceId: inv.id },
        {
          allocations: allocateCredit(
            remaining(inv.payerUserId, cur, at.slice(0, 10)),
            walletMinor,
          ),
        },
      );
    if (card > 0)
      post(
        "card_payment",
        cardPaymentEntries(inv.payerUserId, card, cur),
        at,
        `Card payment · ${inv.number}`,
        { invoiceId: inv.id },
      );
    inv.amountDue = money(0, cur);
    inv.status = "paid";
    inv.paidOn = at.slice(0, 10);
    const mem = world.memberships.find((x) => x.id === inv.membershipId);
    if (
      mem?.status === "past_due" &&
      !world.invoices.some((x) => x.membershipId === mem.id && x.status === "overdue")
    )
      mem.status = "active";
    const oid = invoiceOrder.get(inv.id);
    const o = oid ? orders.find((x) => x.id === oid) : null;
    if (o) {
      o.paidFromWallet = money(o.paidFromWallet.amountMinor + walletMinor, cur);
      o.paidByCard = money(o.paidByCard.amountMinor + card, cur);
      if (o.status === "pending_payment")
        replaceOrder(transitionOrder(o, "paid", { at, byUserId: o.payerUserId }));
    }
    for (const p of plans.filter((x) => x.invoiceId === inv.id && x.status === "active"))
      Object.assign(p, {
        instalments: p.instalments.map((i) =>
          i.status === "paid" ? i : { ...i, status: "paid", paidOn: at.slice(0, 10) },
        ),
        status: "completed",
      });
    emit(
      notificationIntent("payments", "payment_received", {
        dedupeKey: `payment_received:${inv.id}:${at}`,
        recipientUserId: inv.payerUserId,
        title: "Payment received",
        body: `Thanks — ${inv.number} is paid.`,
        createdAt: at,
        data: {
          invoiceId: inv.id,
          paymentId: `pay_${inv.id.slice(4)}`,
          amountMinor: due,
          currency: cur,
        },
      }),
    );
    return { fromWallet: money(walletMinor, cur), byCard: money(card, cur), order: o ?? null };
  }

  const replaceOrder = (next: Order) => {
    const i = orders.findIndex((x) => x.id === next.id);
    orders[i] = next;
    return next;
  };

  // --- pricing ----------------------------------------------------------------------------------
  interface Priced {
    lines: OrderLine[];
    currency: string;
    rateBps: number;
    subtotal: number;
    discount: number;
    tax: number;
    total: number;
    labels: (string | null)[];
    promo: { discount: Discount | null; code: string; message: string | null } | null;
    problems: { field: string; message: string }[];
    scopeId: Id<"scope">;
  }

  function priceDraft(d: OrderDraft, on: IsoDate): Priced {
    const problems: { field: string; message: string }[] = [];
    const scopeId = d.scopeId ?? defaultScopeFor(d.payerUserId);
    if (!scopeOf(scopeId))
      problems.push({ field: "scopeId", message: "Unknown branch or organization" });
    const { currency, rateBps } = taxFor(scopeId);
    const kids = new Set(childrenOf(d.payerUserId));
    if (d.lines.length === 0) problems.push({ field: "lines", message: "Add at least one item" });
    const base = d.lines.map((l, idx) => {
      const p = l.productId ? products.find((x) => x.id === l.productId) : null;
      if (l.productId && !p)
        problems.push({ field: `lines.${idx}.productId`, message: "Unknown product" });
      if (p && !p.active)
        problems.push({ field: `lines.${idx}.productId`, message: `${p.name} isn't on sale` });
      if (p && p.price.currency !== currency)
        problems.push({
          field: `lines.${idx}.productId`,
          message: `${p.name} is priced in ${p.price.currency}, this branch bills in ${currency}`,
        });
      if (!Number.isInteger(l.quantity) || l.quantity < 1)
        problems.push({ field: `lines.${idx}.quantity`, message: "Quantity must be at least 1" });
      if (l.athleteId && !kids.has(l.athleteId))
        problems.push({
          field: `lines.${idx}.athleteId`,
          message: "That athlete isn't in this payer's household",
        });
      const kind: OrderKind = p?.kind ?? l.kind ?? "event";
      if (
        !p &&
        (!l.description?.trim() ||
          !Number.isSafeInteger(l.unitMinor ?? NaN) ||
          (l.unitMinor ?? 0) <= 0)
      )
        problems.push({
          field: `lines.${idx}`,
          message: "A custom item needs a description and a price",
        });
      if (p && p.variants.length > 0 && !l.variant)
        problems.push({ field: `lines.${idx}.variant`, message: "Choose a size" });
      let unit = p?.price.amountMinor ?? l.unitMinor ?? 0;
      let description = p?.name ?? l.description ?? "Item";
      if (kind === "membership" && l.prorateFrom && settings.prorateFirstPeriod) {
        const start = `${l.prorateFrom.slice(0, 8)}01`;
        const end = new Date(Date.UTC(Number(start.slice(0, 4)), Number(start.slice(5, 7)), 0))
          .toISOString()
          .slice(0, 10);
        unit = prorate(unit, start, end, l.prorateFrom);
        description += ` (pro-rated from ${l.prorateFrom})`;
      }
      return { l, p, kind, unit, description, gross: unit * Math.max(1, l.quantity) };
    });
    // Sibling discount on memberships / packs: nth child in the household by id order.
    const orderedKids = [...kids];
    const sibling = base.map((b) =>
      d.applySiblingDiscount &&
      (b.kind === "membership" || b.kind === "session_pack") &&
      b.l.athleteId
        ? bpsOf(b.gross, siblingDiscountBps(orderedKids.indexOf(b.l.athleteId), settings.sibling))
        : 0,
    );
    const labels: (string | null)[] = sibling.map((s) => (s > 0 ? "Sibling discount" : null));
    // Promo code across eligible lines.
    let promo: Priced["promo"] = null;
    const promoShare = base.map(() => 0);
    if (d.promoCode?.trim()) {
      const code = normalizePromoCode(d.promoCode);
      const disc = discounts.find((x) => x.code === code) ?? null;
      const eligibleIdx = base
        .map((b, i) => (disc?.appliesTo.includes(b.kind) ? i : -1))
        .filter((i) => i >= 0);
      const eligibleAmounts = eligibleIdx.map((i) => base[i]!.gross - sibling[i]!);
      const eligibleSum = eligibleAmounts.reduce((s, a) => s + a, 0);
      const msg = !disc
        ? "Unknown code"
        : discountBlocker(disc, {
            today: on,
            kinds: base.map((b) => b.kind),
            subtotalMinor: base.reduce((s, b) => s + b.gross, 0),
            currency,
            payerRedemptions: redemptions.filter(
              (r) => r.discountId === disc.id && r.payerUserId === d.payerUserId,
            ).length,
          });
      if (disc && !msg) {
        const shares = allocateDiscount(eligibleAmounts, discountAmount(disc, eligibleSum));
        eligibleIdx.forEach((i, k) => {
          promoShare[i] = shares[k]!;
          labels[i] = labels[i] ? `${labels[i]} + ${code}` : code;
        });
      }
      promo = { discount: msg ? null : disc, code, message: msg };
    }
    const tax = computeTax(
      base.map((b, i) => ({
        quantity: Math.max(1, b.l.quantity),
        unitMinor: b.unit,
        discountMinor: sibling[i]! + promoShare[i]!,
      })),
      rateBps,
    );
    const lines: OrderLine[] = base.map((b, i) => ({
      id: nid("oln") as OrderLineId,
      productId: b.p?.id ?? null,
      kind: b.kind,
      description: b.description,
      variant: b.l.variant ?? null,
      athleteId: b.l.athleteId ?? null,
      quantity: Math.max(1, b.l.quantity),
      unit: money(b.unit, currency),
      discount: money(tax.lines[i]!.discountMinor, currency),
      net: money(tax.lines[i]!.netMinor, currency),
      tax: money(tax.lines[i]!.taxMinor, currency),
      returnWindowDays: b.p?.returnWindowDays ?? null,
    }));
    return {
      lines,
      currency,
      rateBps,
      subtotal: tax.subtotal,
      discount: tax.discount,
      tax: tax.tax,
      total: tax.total,
      labels,
      promo,
      problems,
      scopeId,
    };
  }

  function createOrderCore(d: OrderDraft & { submit: boolean }, actor: Id<"user">, at: Iso): Order {
    const priced = priceDraft(d, at.slice(0, 10));
    if (priced.problems.length > 0)
      throw new ApiError("invalid_argument", priced.problems[0]!.message, priced.problems);
    if (priced.promo && priced.promo.message)
      throw new ApiError("invalid_argument", priced.promo.message, [
        { field: "promoCode", message: priced.promo.message },
      ]);
    const c = priced.currency;
    const o: Order = {
      id: nid("ord") as OrderId,
      number: `${numbering.orderPrefix}-${++orderNo}`,
      payerUserId: d.payerUserId,
      scopeId: priced.scopeId,
      status: "draft",
      lines: priced.lines,
      currency: c,
      subtotal: money(priced.subtotal, c),
      discount: money(priced.discount, c),
      tax: money(priced.tax, c),
      total: money(priced.total, c),
      paidFromWallet: money(0, c),
      paidByCard: money(0, c),
      refunded: money(0, c),
      discountIds: priced.promo?.discount ? [priced.promo.discount.id] : [],
      promoCode: priced.promo?.discount ? priced.promo.code : null,
      invoiceId: null,
      createdAt: at,
      createdByUserId: actor,
      paidOn: null,
      fulfilledOn: null,
      history: [{ status: "draft", at, byUserId: actor, note: d.note ?? null }],
    };
    orders.push(o);
    if (priced.promo?.discount) {
      priced.promo.discount.redemptions += 1;
      redemptions.push({ discountId: priced.promo.discount.id, payerUserId: d.payerUserId });
    }
    return d.submit ? submitOrder(o, actor, at) : o;
  }

  function submitOrder(o: Order, actor: Id<"user">, at: Iso): Order {
    const next = replaceOrder(transitionOrder(o, "pending_payment", { at, byUserId: actor }));
    const inv = issueInvoice(next, at);
    return replaceOrder({ ...next, invoiceId: inv.id });
  }

  // --- refunds ----------------------------------------------------------------------------------
  const invoiceOf = (id: string | null) =>
    id ? (world.invoices.find((x) => x.id === id) ?? null) : null;
  const paidOnInvoice = (i: Invoice) => i.total.amountMinor - i.amountDue.amountMinor;
  const refundTarget = (r: Pick<Refund, "orderId" | "invoiceId">) => {
    const o = r.orderId ? (orders.find((x) => x.id === r.orderId) ?? null) : null;
    const inv = invoiceOf(o?.invoiceId ?? r.invoiceId);
    return { o, inv };
  };
  const refundsFor = (r: Pick<Refund, "orderId" | "invoiceId">) =>
    refunds.filter((x) =>
      r.orderId ? x.orderId === r.orderId : x.invoiceId === r.invoiceId && !x.orderId,
    );

  function processRefund(r: Refund, at: Iso, decider: Id<"user"> | null) {
    const { o, inv } = refundTarget(r);
    if (!inv) throw bad("There's no invoice to credit");
    const credited = creditNotes.filter((c) => c.invoiceId === inv.id);
    const split = creditNoteSplit({
      refundGross: r.amount.amountMinor,
      invoiceNet: invoiceNet(inv),
      invoiceTax: inv.tax.amountMinor,
      alreadyCreditedNet: credited.reduce((s, c) => s + c.net.amountMinor, 0),
      alreadyCreditedTax: credited.reduce((s, c) => s + c.tax.amountMinor, 0),
    });
    const cur = r.amount.currency;
    const cn: CreditNote = {
      id: nid("crn") as CreditNote["id"],
      number: `${numbering.creditNotePrefix}-${++creditNoteNo}`,
      invoiceId: inv.id,
      invoiceNumber: inv.number,
      refundId: r.id,
      issuedOn: at.slice(0, 10),
      reason: r.note || r.reason.replace(/_/g, " "),
      net: money(split.net, cur),
      tax: money(split.tax, cur),
      total: r.amount,
      issuerEntityId: o ? (issuerFor(o.scopeId)?.entity.id ?? null) : null,
    };
    creditNotes.push(cn);
    post(
      r.destination === "card" ? "refund_to_card" : "refund_to_wallet",
      refundEntries(r.payerUserId, split.net, split.tax, cur, r.destination),
      at,
      `Refund · ${cn.number}`,
      { invoiceId: inv.id, orderId: o?.id, refundId: r.id },
      { actorUserId: decider },
    );
    if (r.destination === "wallet")
      grantCredit({
        payerUserId: r.payerUserId,
        amountMinor: r.amount.amountMinor,
        currency: cur,
        source: "refund",
        reason: `Refund ${cn.number}${o ? ` · ${o.number}` : ""}`,
        expiresOn: null,
        actor: decider,
        at,
        ledger: false,
      });
    Object.assign(r, { status: "processed", processedAt: at, creditNoteId: cn.id });
    if (o) {
      const done = refunds
        .filter((x) => x.orderId === o.id && x.status === "processed")
        .reduce((s, x) => s + x.amount.amountMinor, 0);
      const target = statusAfterRefund(o, done);
      let next: Order = { ...o, refunded: money(done, cur) };
      if (target !== o.status && canTransitionOrder(o.status, target))
        next = transitionOrder(next, target, { at, byUserId: decider, note: cn.number });
      replaceOrder(next);
    }
    emit(
      notificationIntent("payments", "refund_issued", {
        dedupeKey: `refund_issued:${r.id}`,
        recipientUserId: r.payerUserId,
        title: "Refund issued",
        body:
          r.destination === "wallet"
            ? "The credit is in your wallet now."
            : "It can take 5–10 days to reach your card.",
        createdAt: at,
        data: { invoiceId: inv.id, amountMinor: r.amount.amountMinor, currency: cur },
      }),
    );
  }

  function createRefundCore(input: {
    orderId?: OrderId | null;
    invoiceId?: Id<"invoice"> | null;
    amountMinor: number;
    destination: RefundDestination;
    reason: RefundReason;
    note: string;
    returnId?: ReturnId | null;
    by: Id<"user">;
    requestedBy: "family" | "staff";
    at: Iso;
    /** Returns received by staff skip approval — the return itself was approved. */
    preApproved?: boolean;
  }): Refund {
    const o = input.orderId ? (orders.find((x) => x.id === input.orderId) ?? null) : null;
    if (input.orderId && !o) throw notFound("Order");
    const inv = invoiceOf(o?.invoiceId ?? input.invoiceId ?? null);
    if (!o && !inv) throw invalid("Choose an order or an invoice to refund");
    const paid = o ? amountPaid(o) : paidOnInvoice(inv!);
    const target = { orderId: o?.id ?? null, invoiceId: inv?.id ?? null };
    const left = refundableMinor(paid, refundsFor(target));
    const problem = checkRefundAmount(input.amountMinor, left);
    if (problem)
      throw new ApiError("failed_precondition", problem, [
        { field: "amountMinor", message: problem },
      ]);
    if (input.note.length > 500) throw invalid("Keep the note under 500 characters");
    const currency = o?.currency ?? inv!.total.currency;
    const r: Refund = {
      id: nid("rfd") as RefundId,
      orderId: o?.id ?? null,
      invoiceId: inv?.id ?? null,
      returnId: input.returnId ?? null,
      payerUserId: (o?.payerUserId ?? inv!.payerUserId) as Id<"user">,
      amount: money(input.amountMinor, currency),
      destination: input.destination,
      reason: input.reason,
      note: input.note.trim(),
      status: "pending_approval",
      requestedByUserId: input.by,
      requestedBy: input.requestedBy,
      requestedAt: input.at,
      decidedByUserId: null,
      decidedAt: null,
      decisionNote: null,
      processedAt: null,
      creditNoteId: null,
    };
    refunds.push(r);
    const needsApproval =
      !input.preApproved &&
      refundNeedsApproval(
        input.amountMinor,
        input.requestedBy,
        settings.refundApprovalThreshold.amountMinor,
      );
    if (!needsApproval) {
      Object.assign(r, { decidedByUserId: input.by, decidedAt: input.at });
      processRefund(r, input.at, input.by);
    } else if (input.requestedBy === "family") {
      emit(
        refundRequestedIntent({
          recipientUserId: r.payerUserId,
          at: input.at,
          refundId: r.id,
          orderId: r.orderId ?? undefined,
          amount: r.amount,
        }),
      );
    }
    return r;
  }

  function decideRefundCore(
    r: Refund,
    approve: boolean,
    decider: User,
    note: string | null,
    at: Iso,
  ) {
    const blocker = refundDecisionBlocker(r, decider.id);
    if (blocker) throw bad(blocker);
    Object.assign(r, { decidedByUserId: decider.id, decidedAt: at, decisionNote: note });
    if (approve) {
      const left = refundableMinor(
        refundTarget(r).o ? amountPaid(refundTarget(r).o!) : paidOnInvoice(refundTarget(r).inv!),
        refundsFor(r).filter((x) => x.id !== r.id),
      );
      if (r.amount.amountMinor > left)
        throw bad("A refund can't exceed what was paid (less earlier refunds)");
      processRefund(r, at, decider.id);
    } else r.status = "rejected";
    emit(
      refundDecidedIntent({
        recipientUserId: r.payerUserId,
        at,
        refundId: r.id,
        approved: approve,
        amount: r.amount,
        destination: r.destination,
      }),
    );
  }

  // --- views ------------------------------------------------------------------------------------
  const orderKinds = (o: Order) => [...new Set(o.lines.map((l) => l.kind))];
  const orderRow = (o: Order): OrderRow => ({
    id: o.id,
    number: o.number,
    status: o.status,
    kinds: orderKinds(o),
    summary:
      o.lines.length === 1
        ? o.lines[0]!.description
        : `${o.lines[0]?.description ?? "Order"} + ${o.lines.length - 1} more`,
    total: o.total,
    refunded: o.refunded,
    createdAt: o.createdAt,
    payer: payerRef(o.payerUserId),
    athleteNames: [
      ...new Set(o.lines.map((l) => athleteName(l.athleteId)).filter((x): x is string => !!x)),
    ],
  });

  const returningQty = (lineId: string) =>
    returns
      .filter((r) => r.lineId === lineId && r.status !== "rejected")
      .reduce((s, r) => s + r.quantity, 0);

  function lineView(o: Order, l: OrderLine): OrderLineView {
    const blocker = returnBlocker({
      kind: l.kind,
      returnWindowDays: l.returnWindowDays,
      fulfilledOn: o.fulfilledOn,
      today: today(),
      quantity: 1,
      lineQuantity: l.quantity,
      alreadyReturning: returningQty(l.id),
    });
    return {
      id: l.id,
      kind: l.kind,
      description: l.description,
      variant: l.variant,
      athleteName: athleteName(l.athleteId),
      quantity: l.quantity,
      unit: l.unit,
      discount: l.discount,
      net: l.net,
      tax: l.tax,
      total: money(l.net.amountMinor + l.tax.amountMinor, o.currency),
      returnWindowEndsOn:
        l.returnWindowDays !== null && o.fulfilledOn
          ? returnWindowEnd(o.fulfilledOn, l.returnWindowDays)
          : null,
      returnBlocker: ["paid", "fulfilled", "completed", "partially_refunded"].includes(o.status)
        ? blocker
        : "Only paid orders can be returned",
    };
  }

  function refundView(r: Refund, viewer: User): RefundView {
    const { o, inv } = refundTarget(r);
    const decideBlocker = !can(viewer, "invoices.refund")
      ? "Needs the invoices.refund permission"
      : refundDecisionBlocker(r, viewer.id);
    return {
      ...r,
      orderNumber: o?.number ?? null,
      invoiceNumber: inv?.number ?? null,
      payer: payerRef(r.payerUserId),
      requestedByName: nameOf(r.requestedByUserId),
      decidedByName: r.decidedByUserId ? nameOf(r.decidedByUserId) : null,
      creditNote: creditNotes.find((c) => c.id === r.creditNoteId) ?? null,
      overThreshold: r.amount.amountMinor > settings.refundApprovalThreshold.amountMinor,
      can: {
        decide: r.status === "pending_approval" && decideBlocker === null,
        blocker: r.status === "pending_approval" ? decideBlocker : null,
      },
    };
  }

  const returnView = (r: ReturnRequest): ReturnView => ({
    ...r,
    orderNumber: orders.find((o) => o.id === r.orderId)?.number ?? "",
    payer: payerRef(r.payerUserId),
    nextStatuses: nextReturnStatuses(r.status),
  });

  function caseView(c: ResolutionCase, staff: boolean): CaseView {
    return {
      ...c,
      payer: payerRef(c.payerUserId),
      athleteName: athleteName(c.athleteId),
      orderNumber: c.orderId ? (orders.find((o) => o.id === c.orderId)?.number ?? null) : null,
      assigneeName: c.assigneeUserId ? nameOf(c.assigneeUserId) : null,
      notes: c.notes
        .filter((n) => staff || !n.internal)
        .map((n) => ({ ...n, byName: nameOf(n.byUserId) })),
      sla: caseSla(c, now()),
      nextStatuses: staff ? nextCaseStatuses(c.status) : [],
    };
  }

  function disputeView(d: Dispute): DisputeView {
    return {
      ...d,
      orderNumber: d.orderId ? (orders.find((o) => o.id === d.orderId)?.number ?? null) : null,
      invoiceNumber: invoiceOf(d.invoiceId)?.number ?? null,
      payer: payerRef(d.payerUserId),
      deadline: disputeDeadline(d, now()),
      recommendedEvidence: RECOMMENDED_EVIDENCE[d.reason],
      submitBlocker: disputeSubmitBlocker(d, now()),
    };
  }

  function orderView(o: Order, viewer: User): OrderView {
    const staff = roleOf(viewer) !== null && !seesOrder(viewer, o);
    const inv = invoiceOf(o.invoiceId);
    const isPayer = o.payerUserId === viewer.id;
    const orderRefunds = refunds.filter((r) => r.orderId === o.id);
    const left = refundableMinor(amountPaid(o), orderRefunds);
    const lines = o.lines.map((l) => lineView(o, l));
    const { lines: _lines, ...rest } = o;
    return {
      ...rest,
      lines,
      payer: payerRef(o.payerUserId),
      timeline: orderTimeline(o),
      invoice: inv
        ? {
            id: inv.id,
            number: inv.number,
            status: inv.status,
            amountDue: inv.amountDue,
            dueOn: inv.dueOn,
          }
        : null,
      refunds: orderRefunds.map((r) => refundView(r, viewer)),
      returns: returns.filter((r) => r.orderId === o.id).map(returnView),
      cases: cases
        .filter((c) => c.orderId === o.id && (staff || c.payerUserId === viewer.id))
        .map((c) => ({ id: c.id, number: c.number, status: c.status, subject: c.subject })),
      issuer: issuerView(o.scopeId),
      refundable: money(left, o.currency),
      can: {
        pay: isPayer && o.status === "pending_payment" && !!inv && inv.amountDue.amountMinor > 0,
        requestRefund:
          isPayer && left > 0 && !orderRefunds.some((r) => r.status === "pending_approval"),
        requestReturn: isPayer && lines.some((l) => l.returnBlocker === null),
        openCase: isPayer,
        transitions:
          roleOf(viewer) && can(viewer, "orders.manage")
            ? nextOrderStatuses(o.status).filter((s) => MANUAL_ORDER_TRANSITIONS.includes(s))
            : [],
        issueRefund: can(viewer, "refunds.request") && left > 0,
        takePayment:
          roleCan(roleOf(viewer), "payments.record_desk") &&
          o.status === "pending_payment" &&
          !!inv &&
          inv.amountDue.amountMinor > 0,
      },
    };
  }

  function walletView(payerUserId: string, currency = reporting): WalletView {
    const rem = remaining(payerUserId, currency);
    const soon = new Date(now().getTime() + 30 * DAY).toISOString().slice(0, 10);
    const walletTx = txns
      .filter((t) =>
        t.entries.some((e) => e.account === `wallet:${payerUserId}` && e.currency === currency),
      )
      .sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
    let bal = 0;
    const history: WalletHistoryRow[] = walletTx.map((t) => {
      const delta = -t.entries
        .filter((e) => e.account === `wallet:${payerUserId}`)
        .reduce((s, e) => s + e.amountMinor, 0);
      bal += delta;
      const g =
        grants.find((x) => x.id === t.ref?.grantId) ??
        (t.ref?.refundId
          ? grants.find(
              (x) => x.source === "refund" && x.grantedAt === t.at && x.payerUserId === payerUserId,
            )
          : undefined);
      return {
        id: t.id,
        at: t.at,
        kind: t.kind,
        description: t.memo,
        amount: money(delta, currency),
        balanceAfter: money(bal, currency),
        source: t.kind === "credit_expiry" ? null : (g?.source ?? null),
        expiresOn: t.kind === "credit_expiry" ? null : (g?.expiresOn ?? null),
      };
    });
    return {
      balance: money(walletBalance(txns, payerUserId, currency), currency),
      usable: money(usableCredit(rem), currency),
      grants: rem
        .map((g) => ({
          ...g,
          expiringSoon:
            !g.expired && g.remainingMinor > 0 && g.expiresOn !== null && g.expiresOn <= soon,
        }))
        .sort((a, b) => b.grantedAt.localeCompare(a.grantedAt)),
      history: history.reverse(),
    };
  }

  // --- seed -------------------------------------------------------------------------------------
  function seed() {
    const prod = (
      id: string,
      kind: OrderKind,
      name: string,
      priceMinor: number,
      extra: Partial<Product> = {},
    ) =>
      products.push({
        id: `prd_${id}` as ProductId,
        kind,
        name,
        description: extra.description ?? "",
        price: money(priceMinor, extra.price?.currency ?? "AED"),
        returnWindowDays: extra.returnWindowDays ?? null,
        variants: extra.variants ?? [],
        sessions: extra.sessions ?? null,
        active: extra.active ?? true,
      });
    const SIZES = ["YS", "YM", "YL", "S", "M", "L"];
    prod("kit_home", "kit", "Home kit (shirt + shorts)", 18_000, {
      returnWindowDays: 14,
      variants: SIZES,
      description: "Match-day kit with academy crest",
    });
    prod("kit_training", "kit", "Training top", 9_500, { returnWindowDays: 14, variants: SIZES });
    prod("kit_bag", "kit", "Academy backpack", 12_000, { returnWindowDays: 30 });
    prod("kit_goggles", "kit", "Swim goggles", 4_500, {
      returnWindowDays: 7,
      description: "Unopened only (hygiene)",
    });
    prod("pack_football_10", "session_pack", "Football · 10-session pack", 120_000, {
      sessions: 10,
    });
    prod("pack_tennis_5", "session_pack", "Tennis · 5 private lessons", 150_000, { sessions: 5 });
    prod("camp_winter", "camp", "Winter camp · 5 days", 95_000, {
      description: "Mon–Fri, 9:00–14:00, lunch included",
    });
    prod("camp_swim_riyadh", "camp", "Riyadh swim camp · 4 days", 80_000, {
      price: money(0, "SAR"),
      description: "Stroke clinic at Riyadh Aquatics Club",
    });
    products[products.length - 1]!.price = money(80_000, "SAR");
    prod("event_gala", "event", "Autumn gala entry", 6_000);
    prod("event_tournament", "event", "Futsal tournament entry", 15_000);
    prod("membership_football", "membership", "Football · Monthly membership", 45_000, {
      description: "2 sessions a week + weekend fixtures",
    });
    prod("kit_old_shirt", "kit", "2025 home shirt", 12_000, {
      returnWindowDays: 14,
      variants: SIZES,
      active: false,
    });

    // Discounts & promo codes.
    const disc = (d: Omit<Discount, "createdAt">) =>
      discounts.push({ ...d, createdAt: seedAt(-60) });
    disc({
      id: "dsc_school10",
      name: "Back to school",
      code: "SCHOOL10",
      kind: "percent",
      value: 1000,
      currency: null,
      appliesTo: ["kit", "camp"],
      validFrom: seedAt(-30).slice(0, 10),
      validUntil: seedAt(30).slice(0, 10),
      maxRedemptions: 200,
      redemptions: 41,
      perPayerLimit: 1,
      minSubtotalMinor: 5_000,
      active: true,
    });
    disc({
      id: "dsc_winter50",
      name: "Winter camp early bird",
      code: "WINTER50",
      kind: "fixed",
      value: 5_000,
      currency: "AED",
      appliesTo: ["camp"],
      validFrom: null,
      validUntil: seedAt(45).slice(0, 10),
      maxRedemptions: 50,
      redemptions: 12,
      perPayerLimit: 1,
      minSubtotalMinor: 0,
      active: true,
    });
    disc({
      id: "dsc_bringafriend",
      name: "Bring a friend",
      code: "FRIEND15",
      kind: "percent",
      value: 1500,
      currency: null,
      appliesTo: ["session_pack", "membership"],
      validFrom: null,
      validUntil: null,
      maxRedemptions: null,
      redemptions: 7,
      perPayerLimit: 1,
      minSubtotalMinor: 0,
      active: true,
    });
    disc({
      id: "dsc_summer",
      name: "Summer sale",
      code: "SUMMER25",
      kind: "percent",
      value: 2500,
      currency: null,
      appliesTo: ["kit"],
      validFrom: seedAt(-120).slice(0, 10),
      validUntil: seedAt(-40).slice(0, 10),
      maxRedemptions: 100,
      redemptions: 88,
      perPayerLimit: 2,
      minSubtotalMinor: 0,
      active: true,
    });
    disc({
      id: "dsc_staff",
      name: "Staff family",
      code: null,
      kind: "percent",
      value: 2000,
      currency: null,
      appliesTo: ["membership", "session_pack", "camp", "kit", "event"],
      validFrom: null,
      validUntil: null,
      maxRedemptions: null,
      redemptions: 3,
      perPayerLimit: null,
      minSubtotalMinor: 0,
      active: false,
    });

    const staffId = "usr_reem" as Id<"user">;
    const frontDesk = (
      world.users.some((u) => u.id === "usr_hessa") ? "usr_hessa" : staffId
    ) as Id<"user">;
    const mk = (
      payer: string,
      lines: OrderDraft["lines"],
      days: number,
      extra: Partial<OrderDraft> & { submit?: boolean } = {},
    ) =>
      createOrderCore(
        { payerUserId: payer as Id<"user">, lines, submit: extra.submit ?? true, ...extra },
        (extra.submit === false ? staffId : payer) as Id<"user">,
        seedAt(days, 9),
      );
    const BRANDS = ["visa", "mastercard", "visa", "amex"] as const;
    let cardNo = 0;
    const ensureCard = (userId: string) => {
      if (methodsOf(userId).length > 0) return;
      const brand = BRANDS[cardNo % BRANDS.length]!;
      const last4 = String(1000 + ((cardNo * 7919) % 9000));
      cardNo += 1;
      world.paymentMethods.set(userId, [
        {
          id: `pm_${userId.slice(4)}_card`,
          brand,
          last4,
          expMonth: 1 + (cardNo % 12),
          expYear: world.now.getUTCFullYear() + 1 + (cardNo % 3),
          isDefault: true,
          provider: "stripe",
          providerRef: `pm_fx_${userId.slice(4)}`,
          autopay: cardNo % 2 === 0,
          addedAt: seedAt(-200),
        } as SavedPaymentMethod,
      ]);
    };
    const pay = (o: Order, days: number, wallet = 0) => {
      const inv = invoiceOf(o.invoiceId)!;
      ensureCard(o.payerUserId);
      const pm = methodsOf(o.payerUserId).find((p) => p.isDefault) ?? methodsOf(o.payerUserId)[0];
      settle(inv, wallet, pm?.id ?? null, seedAt(days, 11));
      return orders.find((x) => x.id === o.id)!;
    };
    const move = (o: Order, to: OrderStatus, days: number, by: string | null = staffId) =>
      replaceOrder(
        transitionOrder(
          orders.find((x) => x.id === o.id)!,
          to,
          { at: seedAt(days, 15), byUserId: by as Id<"user"> | null },
        ),
      );

    // Wallet grants for the demo households.
    grantCredit({
      payerUserId: "usr_sara",
      amountMinor: 9_000,
      currency: "AED",
      source: "make_up",
      reason: "Make-up credit · U10 session cancelled (pitch closure)",
      expiresOn: seedAt(20).slice(0, 10),
      actor: staffId,
      at: seedAt(-25),
    });
    grantCredit({
      payerUserId: "usr_sara",
      amountMinor: 5_000,
      currency: "AED",
      source: "promo",
      reason: "Welcome back promo",
      expiresOn: null,
      actor: staffId,
      at: seedAt(-50),
    });
    grantCredit({
      payerUserId: "usr_khalid",
      amountMinor: 3_000,
      currency: "AED",
      source: "make_up",
      reason: "Make-up credit · swim session cancelled",
      expiresOn: seedAt(60).slice(0, 10),
      actor: staffId,
      at: seedAt(-8),
    });
    grantCredit({
      payerUserId: "usr_omar",
      amountMinor: 2_500,
      currency: "AED",
      source: "manual_adjustment",
      reason: "Goodwill — late invoice correction",
      expiresOn: null,
      actor: staffId,
      at: seedAt(-15),
    });
    grantCredit({
      payerUserId: "usr_nadia",
      amountMinor: 10_000,
      currency: "AED",
      source: "promo",
      reason: "Summer referral bonus",
      expiresOn: seedAt(-5).slice(0, 10),
      actor: staffId,
      at: seedAt(-90),
    });
    grantCredit({
      payerUserId: "usr_nadia",
      amountMinor: 4_000,
      currency: "AED",
      source: "make_up",
      reason: "Make-up credit · gala postponed",
      expiresOn: seedAt(75).slice(0, 10),
      actor: staffId,
      at: seedAt(-4),
    });

    // 1. Sara — kit for Adam, fulfilled 6 days ago (inside the return window).
    let o1 = mk(
      "usr_sara",
      [
        { productId: "prd_kit_home", athleteId: "ath_adam", variant: "YM", quantity: 1 },
        { productId: "prd_kit_bag", athleteId: "ath_adam", quantity: 1 },
      ],
      -9,
    );
    o1 = pay(o1, -9);
    move(o1, "fulfilled", -6);
    // 2. Sara — winter camp for Layla, split: wallet credit + card.
    let o2 = mk(
      "usr_sara",
      [{ productId: "prd_camp_winter", athleteId: "ath_layla", quantity: 1 }],
      -10,
      { promoCode: "WINTER50" },
    );
    o2 = pay(o2, -10, 5_000);
    // 3. Sara — football pack for Adam, completed, one session refunded to wallet.
    let o3 = mk(
      "usr_sara",
      [{ productId: "prd_pack_football_10", athleteId: "ath_adam", quantity: 1 }],
      -45,
    );
    o3 = pay(o3, -45);
    move(o3, "fulfilled", -44);
    move(o3, "completed", -12);
    createRefundCore({
      orderId: o3.id,
      amountMinor: 12_600,
      destination: "wallet",
      reason: "session_cancelled",
      note: "One session lost to the heatwave closure",
      by: staffId,
      requestedBy: "staff",
      at: seedAt(-11),
    });
    // 4. Khalid — gala entry for Layla, awaiting payment (payable with split).
    mk("usr_khalid", [{ productId: "prd_event_gala", athleteId: "ath_layla", quantity: 1 }], -2);
    // 5. Omar — tennis lessons for Yousef, paid; family refund request pending (injury).
    let o5 = mk(
      "usr_omar",
      [{ productId: "prd_pack_tennis_5", athleteId: "ath_yousef", quantity: 1 }],
      -20,
    );
    o5 = pay(o5, -19);
    move(o5, "fulfilled", -19);
    createRefundCore({
      orderId: o5.id,
      amountMinor: 94_500,
      destination: "card",
      reason: "injury_medical",
      note: "Wrist fracture — doctor's note attached, 3 lessons unused",
      by: "usr_omar" as Id<"user">,
      requestedBy: "family",
      at: seedAt(-1, 18),
    });
    // 6. Nadia — Riyadh swim camp for Zain (SAR, KSA VAT through the KSA entity).
    let o6 = mk(
      "usr_nadia",
      [{ productId: "prd_camp_swim_riyadh", athleteId: "ath_zain", quantity: 1 }],
      -6,
      { scopeId: "scp_riyadh" as Id<"scope"> },
    );
    o6 = pay(o6, -6);

    // Generated households for console volume.
    const genPayers = world.users.filter((u) => u.id.startsWith("usr_g_")).slice(0, 18);
    const kit = ["prd_kit_home", "prd_kit_training"] as const;
    genPayers.forEach((u, i) => {
      const kid = childrenOf(u.id)[0] as Id<"athlete"> | undefined;
      const k = i % 6;
      const days = -3 - i * 3;
      const lines: OrderDraft["lines"] =
        k === 0 || k === 3
          ? [
              {
                productId: kit[i % 2]!,
                athleteId: kid ?? null,
                variant: SIZES[i % SIZES.length]!,
                quantity: 1 + (i % 2),
              },
            ]
          : k === 1
            ? [{ productId: "prd_camp_winter", athleteId: kid ?? null, quantity: 1 }]
            : k === 2
              ? [{ productId: "prd_event_tournament", athleteId: kid ?? null, quantity: 1 }]
              : k === 4
                ? [{ productId: "prd_pack_football_10", athleteId: kid ?? null, quantity: 1 }]
                : [{ productId: "prd_kit_goggles", athleteId: kid ?? null, quantity: 2 }];
      let o = mk(u.id, lines, days, { promoCode: k === 0 && i < 6 ? "SCHOOL10" : null });
      if (i === 5) return; // stays pending_payment
      if (i === 7) {
        move(o, "cancelled", days + 1, u.id);
        return;
      }
      o = pay(o, days + 1);
      if (lines[0]!.productId?.startsWith("prd_kit")) move(o, "fulfilled", Math.min(-1, days + 3));
      if (i >= 12 && (k === 2 || k === 4)) {
        move(o, "fulfilled", days + 2);
        move(o, "completed", days + 5);
      }
    });
    const genOrders = orders.filter((o) => o.payerUserId.startsWith("usr_g_"));
    const kitOrders = genOrders.filter(
      (o) => o.status === "fulfilled" && o.lines[0]!.kind === "kit",
    );
    // Returns: requested, approved, received.
    const ret = (
      o: Order,
      status: ReturnStatus,
      reason: ReturnRequest["reason"],
      resolution: ReturnRequest["resolution"],
      days: number,
    ) => {
      const l = o.lines[0]!;
      const history: ReturnRequest["history"][number][] = [
        { status: "requested", at: seedAt(days), byUserId: o.payerUserId, note: null },
      ];
      if (status !== "requested")
        history.push({ status: "approved", at: seedAt(days + 1), byUserId: frontDesk, note: null });
      if (status === "received")
        history.push({
          status: "received",
          at: seedAt(Math.min(0, days + 2)),
          byUserId: frontDesk,
          note: "Tags on, unworn",
        });
      returns.push({
        id: nid("rtn") as ReturnId,
        orderId: o.id,
        lineId: l.id,
        payerUserId: o.payerUserId,
        itemName: l.description,
        quantity: 1,
        reason,
        resolution,
        exchangeVariant: resolution === "exchange" ? "L" : null,
        note:
          reason === "wrong_size"
            ? "Too small across the shoulders"
            : "Stitching came loose after one wash",
        status,
        requestedAt: seedAt(days),
        windowEndsOn: returnWindowEnd(o.fulfilledOn!, l.returnWindowDays ?? 14),
        history,
        refundId: null,
      });
    };
    if (kitOrders[0]) ret(kitOrders[0], "requested", "wrong_size", "exchange", -1);
    if (kitOrders[1]) ret(kitOrders[1], "approved", "damaged", "refund", -3);
    if (kitOrders[2]) ret(kitOrders[2], "received", "wrong_size", "refund", -4);

    // Refunds: a staff request over the threshold (front desk → owner approves), a rejected one,
    // and a full duplicate-charge refund to card.
    const campPaid = genOrders.filter((o) => o.status === "paid" && o.lines[0]!.kind === "camp");
    if (campPaid[0])
      createRefundCore({
        orderId: campPaid[0].id,
        amountMinor: campPaid[0].total.amountMinor,
        destination: "card",
        reason: "relocation",
        note: "Family relocating to Abu Dhabi before the camp",
        by: frontDesk,
        requestedBy: "staff",
        at: seedAt(-2, 12),
      });
    const packPaid = genOrders.filter(
      (o) => o.lines[0]!.kind === "session_pack" && amountPaid(o) > 0,
    );
    if (packPaid[0]) {
      const r = createRefundCore({
        orderId: packPaid[0].id,
        amountMinor: 30_000,
        destination: "wallet",
        reason: "service_quality",
        note: "Unhappy with group size",
        by: packPaid[0].payerUserId,
        requestedBy: "family",
        at: seedAt(-6),
      });
      Object.assign(r, {
        status: "rejected",
        decidedByUserId: staffId,
        decidedAt: seedAt(-5),
        decisionNote: "Group sizes are within the published ratio; offered a case instead",
      });
    }
    const eventPaid = genOrders.filter((o) => o.lines[0]!.kind === "event" && o.status === "paid");
    if (eventPaid[0])
      createRefundCore({
        orderId: eventPaid[0].id,
        amountMinor: eventPaid[0].total.amountMinor,
        destination: "card",
        reason: "duplicate_charge",
        note: "Paid twice at the front desk",
        by: staffId,
        requestedBy: "staff",
        at: seedAt(-3, 16),
      });

    // Disputes (chargebacks).
    const dsp = (
      o: Order | undefined,
      reason: Dispute["reason"],
      status: Dispute["status"],
      openedDays: number,
      dueDays: number,
      evidence: Dispute["evidence"] = [],
    ) => {
      if (!o) return;
      disputes.push({
        id: nid("dsp") as DisputeId,
        providerRef: `dp_${o.id.slice(4)}${openedDays * -1}`,
        orderId: o.id,
        invoiceId: o.invoiceId,
        payerUserId: o.payerUserId,
        amount: money(amountPaid(o) || o.total.amountMinor, o.currency),
        reason,
        status,
        openedAt: seedAt(openedDays),
        evidenceDueBy: seedAt(dueDays, 23),
        evidence,
        submittedAt: status === "needs_response" ? null : seedAt(openedDays + 3),
        closedAt: status === "won" || status === "lost" ? seedAt(openedDays + 20) : null,
      });
    };
    const paidGen = genOrders.filter(
      (o) => amountPaid(o) > 0 && !refunds.some((r) => r.orderId === o.id),
    );
    dsp(paidGen[0], "product_not_received", "needs_response", -4, 3);
    dsp(paidGen[1], "fraudulent", "needs_response", -2, 9, [
      { kind: "receipt", name: "receipt.pdf", addedAt: seedAt(-1), addedByUserId: staffId },
    ]);
    dsp(paidGen[2], "subscription_canceled", "under_review", -12, -2, [
      {
        kind: "cancellation_policy",
        name: "terms-2026.pdf",
        addedAt: seedAt(-10),
        addedByUserId: staffId,
      },
      {
        kind: "attendance_record",
        name: "attendance-sep.csv",
        addedAt: seedAt(-10),
        addedByUserId: staffId,
      },
    ]);
    dsp(paidGen[3], "duplicate", "won", -60, -45, [
      { kind: "receipt", name: "receipt.pdf", addedAt: seedAt(-58), addedByUserId: staffId },
    ]);

    // Resolution cases.
    const kase = (
      c: Omit<ResolutionCase, "id" | "number" | "slaDueAt" | "notes" | "outcome" | "resolvedAt"> &
        Partial<ResolutionCase>,
    ) => {
      const full: ResolutionCase = {
        id: nid("cas") as CaseId,
        number: `CASE-${++caseNo}`,
        slaDueAt: caseSlaDue(c.openedAt, c.priority),
        notes: [],
        outcome: null,
        resolvedAt: null,
        ...c,
      };
      cases.push(full);
      return full;
    };
    kase({
      payerUserId: "usr_sara",
      athleteId: "ath_adam",
      orderId: null,
      category: "billing",
      priority: "high",
      subject: "Charged for a week Adam was away",
      description: "Adam was on a school trip 8–12 Sept and we were still billed for the sessions.",
      status: "open",
      openedAt: seedAt(-1, 8),
      assigneeUserId: null,
    });
    kase({
      payerUserId: "usr_khalid",
      athleteId: "ath_layla",
      orderId: null,
      category: "session_quality",
      priority: "normal",
      subject: "Swim group is too big on Tuesdays",
      description: "Layla says there are 14 kids in her lane on Tuesdays.",
      status: "in_progress",
      openedAt: seedAt(-2, 17),
      assigneeUserId: frontDesk,
      notes: [
        {
          at: seedAt(-2, 18),
          byUserId: frontDesk,
          body: "Checked the register — 12 on Tuesday. Asking the head coach.",
          internal: true,
        },
        {
          at: seedAt(-1, 9),
          byUserId: frontDesk,
          body: "Thanks Khalid — we're looking at splitting the Tuesday group and will update you by Friday.",
          internal: false,
        },
      ],
    });
    kase({
      payerUserId: "usr_omar",
      athleteId: "ath_yousef",
      orderId: o5.id,
      category: "billing",
      priority: "high",
      subject: "Refund for tennis lessons after injury",
      description: "Yousef broke his wrist; he can't use the remaining lessons.",
      status: "awaiting_family",
      openedAt: seedAt(-3, 12),
      assigneeUserId: staffId,
      notes: [
        {
          at: seedAt(-2, 10),
          byUserId: staffId,
          body: "Could you send the doctor's note so we can approve the refund?",
          internal: false,
        },
      ],
    });
    if (genPayers[2])
      kase({
        payerUserId: genPayers[2].id,
        athleteId: (childrenOf(genPayers[2].id)[0] ?? null) as Id<"athlete"> | null,
        orderId: null,
        category: "facilities",
        priority: "normal",
        subject: "No shade at the Marina pitch",
        description: "Parents wait in the sun during sessions.",
        status: "resolved",
        openedAt: seedAt(-20),
        assigneeUserId: staffId,
        resolvedAt: seedAt(-18),
        outcome: {
          kind: "credit",
          amount: money(5_000, "AED"),
          summary: "Shade sails ordered; 50 AED goodwill credit added",
        },
      });
    if (genPayers[4])
      kase({
        payerUserId: genPayers[4].id,
        athleteId: (childrenOf(genPayers[4].id)[0] ?? null) as Id<"athlete"> | null,
        orderId: null,
        category: "scheduling",
        priority: "low",
        subject: "Clash with school exams",
        description: "Can we move to the Thursday group in December?",
        status: "closed",
        openedAt: seedAt(-30),
        assigneeUserId: frontDesk,
        resolvedAt: seedAt(-27),
        outcome: {
          kind: "no_action",
          amount: null,
          summary: "Moved to Thursdays for December — no charge",
        },
      });
    if (genPayers[6])
      kase({
        payerUserId: genPayers[6].id,
        athleteId: (childrenOf(genPayers[6].id)[0] ?? null) as Id<"athlete"> | null,
        orderId: null,
        category: "coach_conduct",
        priority: "high",
        subject: "Coach raised his voice at the kids",
        description: "During Saturday's session the coach shouted at the U12 girls.",
        status: "open",
        openedAt: seedAt(-2, 7),
        assigneeUserId: null,
      });

    // Payment plans (instalments) for two open invoices.
    const openInv = world.invoices.filter((i) => i.status === "issued" || i.status === "overdue");
    const planFor = (inv: Invoice | undefined, count: number, firstDays: number, paidN: number) => {
      if (!inv) return;
      const inst = scheduleInstalments(inv.amountDue, count, seedAt(firstDays).slice(0, 10)).map(
        (i) => (i.n <= paidN ? { ...i, status: "paid" as const, paidOn: i.dueOn } : i),
      );
      plans.push(
        refreshPlan(
          {
            id: nid("ipl") as PaymentPlanId,
            payerUserId: inv.payerUserId,
            invoiceId: inv.id,
            orderId: invoiceOrder.get(inv.id) ?? null,
            description: inv.lines[0]?.description ?? inv.number,
            total: inv.amountDue,
            instalments: inst,
            autopay: true,
            paymentMethodId: methodsOf(inv.payerUserId)[0]?.id ?? null,
            status: "active",
            createdAt: seedAt(firstDays - 2),
          },
          today(),
        ),
      );
    };
    planFor(
      openInv.find((i) => i.payerUserId === "usr_omar"),
      3,
      -10,
      1,
    );
    planFor(
      openInv.find((i) => i.payerUserId.startsWith("usr_g_") && i.status === "overdue"),
      4,
      -70,
      1,
    );
    planFor(
      openInv.filter((i) => i.payerUserId.startsWith("usr_g_") && i.status === "issued")[1],
      2,
      5,
      0,
    );

    // A membership freeze on the books.
    const m = world.memberships.find(
      (x) => x.status === "active" && x.payerUserId.startsWith("usr_g_"),
    );
    if (m)
      freezes.push({
        membershipId: m.id,
        from: seedAt(-80).slice(0, 10),
        until: seedAt(-60).slice(0, 10),
        reason: "Summer travel",
        requestedAt: seedAt(-85),
      });
  }

  // Saved cards: world methods become `SavedPaymentMethod`s (brand/last4/expiry + provider ref).
  for (const [userId, list] of world.paymentMethods)
    world.paymentMethods.set(
      userId,
      list.map((p, i) => ({
        provider: "stripe" as const,
        providerRef: `pm_fx_${p.id.replace(/^pm_/, "")}`,
        autopay: i === 0 && p.isDefault,
        addedAt: new Date(t0 - (200 - i * 30) * DAY).toISOString(),
        ...p,
      })),
    );
  syncInvoices();
  if (world.demo) seed();
  expireCredit(world.now.toISOString().slice(0, 10));

  // --- helpers for methods ------------------------------------------------------------------------
  const orderOr404 = (u: User, id: string, staffPerm?: CommercePermission): Order => {
    const o = orders.find((x) => x.id === id);
    if (!o) throw notFound("Order");
    if (seesOrder(u, o)) return o;
    if (roleOf(u) && (!staffPerm || can(u, staffPerm))) return o;
    throw notFound("Order");
  };
  const bulk = <T extends string>(ids: readonly T[], fn: (id: T) => void): CommerceBulkResult => {
    if (ids.length === 0) throw invalid("Select at least one row");
    if (ids.length > MAX_BULK) throw invalid(`At most ${MAX_BULK} rows at a time`);
    const ok: string[] = [];
    const failed: { id: string; message: string }[] = [];
    for (const id of new Set(ids)) {
      try {
        fn(id);
        ok.push(id);
      } catch (e) {
        failed.push({ id, message: e instanceof Error ? e.message : "Failed" });
      }
    }
    return { ok, failed };
  };
  const invoiceForPayment = (u: User, q: { invoiceId?: string; orderId?: string }) => {
    let inv: Invoice | null = null;
    if (q.orderId) {
      const o = orderOr404(u, q.orderId);
      inv = invoiceOf(o.invoiceId);
      if (!inv) throw bad("This order has no invoice yet");
    } else if (q.invoiceId) {
      inv = invoiceOf(q.invoiceId);
      if (!inv || !(inv.payerUserId === u.id || household(u).has(inv.athleteId)))
        throw notFound("Invoice");
    } else throw invalid("Choose an invoice or an order");
    if (inv.payerUserId !== u.id)
      throw new ApiError("permission_denied", "Only the designated payer can pay this");
    return inv;
  };
  const caseOr404 = (u: User, id: string) => {
    const c = cases.find((x) => x.id === id);
    if (!c) throw notFound("Case");
    if (c.payerUserId === u.id) return { c, staff: false };
    if (can(u, "cases.manage")) return { c, staff: true };
    throw notFound("Case");
  };
  const settingsView = (u: User): CommerceSettings => ({
    ...structuredClone(settings),
    can: { edit: can(u, "discounts.manage") },
  });
  const zatcaParty = (e: BusinessEntity): ZatcaParty => ({
    name: e.legalName,
    vatNumber: e.vatNumber,
    crNumber: e.crNumber,
    address: zatca.get(e.id)?.address ?? null,
  });
  function invoicingView(u: User): InvoicingSettingsView {
    const depthOf = (id: string) => ancestorsOf(id).length;
    return {
      entities: entities.map((e) => {
        const z = zatca.get(e.id) ?? null;
        const regime = taxRegimeFor(e.country);
        return {
          entity: {
            id: e.id,
            legalName: e.legalName,
            country: e.country,
            type: e.type,
            status: e.status,
            assignedScopeIds: e.assignedScopeIds,
          },
          vatNumberMasked: maskTaxNumber(e.vatNumber),
          crNumberMasked: maskTaxNumber(e.crNumber),
          regime,
          missing:
            resolveInvoiceIssuer(e.assignedScopeIds[0] ?? ("scp_none" as Id<"scope">), [], [e])
              ?.missing ?? [],
          zatca: z,
          zatcaMissing: regime.eInvoicing === "zatca" ? zatcaReadiness(zatcaParty(e)) : [],
        };
      }),
      scopes: world.scopes
        .filter((s) => s.type !== "team" && (s.status ?? "active") === "active")
        .map((s) => {
          const i = issuerFor(s.id);
          return {
            scopeId: s.id,
            name: s.name,
            kind: s.type,
            depth: depthOf(s.id),
            entityId: i?.entity.id ?? null,
            inheritedFrom: i?.inheritedFrom ?? null,
            regime: i?.regime ?? null,
          };
        }),
      numbering: { ...numbering },
      can: { edit: can(u, "tax.manage") },
    };
  }

  // --- the methods --------------------------------------------------------------------------------
  // --- Finance › Invoices (pilot): issue, void, remind, record a transfer / cash payment ------
  const adminInvoiceRowOf = (i: Invoice): AdminInvoiceRow => {
    const en = world.enrollments.find((e) => e.athleteId === i.athleteId && e.endedOn === null);
    return {
      ...i,
      athleteName: athleteName(i.athleteId) ?? "Unknown",
      payerName: nameOf(i.payerUserId),
      teamName: en ? (world.teams.find((t) => t.id === en.teamId)?.name ?? null) : null,
    };
  };
  const remindedOn = new Map<string, IsoDate>();
  /** Stripe Connect onboarding (skeleton): one fake connected account per academy. */
  let connect: { ref: string; country: string; at: Iso } | null = null;
  const connectState = (): ConnectStatus =>
    connect
      ? {
          connected: true,
          accountRef: `acct_…${connect.ref.slice(-4)}`,
          country: connect.country,
          chargesEnabled: false,
          payoutsEnabled: false,
          detailsSubmitted: false,
          currentlyDue: ["external_account", "business_profile.url"],
          state: "onboarding",
          updatedAt: connect.at,
        }
      : {
          connected: false,
          accountRef: null,
          country: null,
          chargesEnabled: false,
          payoutsEnabled: false,
          detailsSubmitted: false,
          currentlyDue: [],
          state: "not_started",
          updatedAt: null,
        };
  const needFinance = (u: User, what: string) => {
    if (!roleOf(u)) throw new ApiError("permission_denied", "This account has no console access");
    if (!roleCan(roleOf(u), "finance.manage"))
      throw new ApiError("permission_denied", `Your role can't ${what}`);
  };
  const bulkIds = <T extends string>(ids: readonly T[]) => {
    const unique = [...new Set(ids)];
    if (!unique.length || unique.length > MAX_BULK) throw invalid(`Choose 1–${MAX_BULK} invoices`);
    return unique;
  };

  const methods: CommerceApi = {
    // family: wallet & cards -----------------------------------------------------------------------
    wallet: () =>
      run(() => {
        sync();
        return walletView(currentUser().id);
      }),

    savedPaymentMethods: () => run(() => methodsOf(currentUser().id)),

    createCardSetup: (input) =>
      idempotent("createCardSetup", input.idempotencyKey, () => {
        const u = currentUser();
        const id = `seti_fake_${nid("s").slice(2)}`;
        return {
          provider: "fake" as const,
          setupIntentRef: id,
          clientSecret: `${id}_secret_fake`,
          customerRef: `cus_fake_${u.id.slice(4)}`,
        };
      }),

    connectStatus: () =>
      run(() => {
        needFinance(currentUser(), "view payment settings");
        return connectState();
      }),

    startConnectOnboarding: (input) =>
      idempotent("startConnectOnboarding", input.idempotencyKey, () => {
        needFinance(currentUser(), "connect a payments account");
        for (const [f, u] of [
          ["returnUrl", input.returnUrl],
          ["refreshUrl", input.refreshUrl],
        ] as const)
          if (!/^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(u))
            throw invalid(`${f} must be https`);
        connect ??= { ref: "acct_fake_0001", country: input.country ?? "AE", at: nowIso() };
        return {
          url: `https://connect.stripe.test/setup/${connect.ref}`,
          expiresAt: new Date(now().getTime() + 5 * 60_000).toISOString(),
          status: connectState(),
        };
      }),

    connectPayouts: () =>
      run(() => {
        needFinance(currentUser(), "view payouts");
        return { payouts: [], status: connectState() };
      }),

    issueInvoice: (input) =>
      idempotent("issueInvoice", input.idempotencyKey, () => {
        const u = currentUser();
        needFinance(u, "issue invoices");
        const a = world.athletes.find((x) => x.id === input.athleteId);
        if (!a) throw notFound("Athlete");
        const description = input.description.trim();
        if (!description) throw invalid("Describe the charge");
        if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0)
          throw invalid("Amount must be a positive whole number of minor units");
        if (input.dueOn < today()) throw invalid("Due date must be today or later");
        const m = world.memberships.find((x) => x.athleteId === a.id && x.status !== "cancelled");
        const payer =
          input.payerUserId ??
          m?.payerUserId ??
          world.guardians.find((g) => g.athleteId === a.id && g.isPrimary)?.userId;
        if (!payer) throw invalid("Choose who pays this invoice");
        const en = world.enrollments.find((e) => e.athleteId === a.id && e.endedOn === null);
        const team = en ? world.teams.find((t) => t.id === en.teamId) : undefined;
        const { currency, rateBps } = taxFor(team?.branchScopeId ?? defaultScopeFor(payer));
        const tax = computeTax(
          [{ quantity: 1, unitMinor: input.amountMinor, discountMinor: 0 }],
          rateBps,
        );
        const n = nextInvoiceNumber();
        const inv: Invoice = {
          id: `inv_${n}` as Id<"invoice">,
          number: `${numbering.invoicePrefix}-${n}`,
          membershipId: null,
          athleteId: a.id,
          payerUserId: payer as Id<"user">,
          status: "issued",
          issuedOn: today(),
          dueOn: input.dueOn,
          lines: [
            {
              description,
              quantity: 1,
              unit: money(input.amountMinor, currency),
              total: money(tax.total, currency),
            },
          ],
          subtotal: money(tax.subtotal, currency),
          discount: money(tax.discount, currency),
          tax: money(tax.tax, currency),
          total: money(tax.total, currency),
          amountDue: money(tax.total, currency),
          paidOn: null,
        };
        world.invoices.push(inv);
        syncInvoices();
        audit({
          action: "invoice.issued",
          target: { type: "invoice", id: inv.id, label: inv.number, athleteId: a.id },
          before: null,
          after: auditSnapshot({ total: inv.total, dueOn: inv.dueOn }),
          idempotencyKey: input.idempotencyKey,
        });
        return adminInvoiceRowOf(inv);
      }),

    voidInvoices: (input) =>
      idempotent("voidInvoices", input.idempotencyKey, () => {
        const u = currentUser();
        needFinance(u, "void invoices");
        const reason = input.reason.trim();
        if (!reason) throw invalid("Give a reason");
        const out: CommerceBulkResult = { ok: [], failed: [] };
        const ok: string[] = [];
        const failed: { id: string; message: string }[] = [];
        for (const id of bulkIds(input.invoiceIds)) {
          const inv = world.invoices.find((x) => x.id === id);
          if (!inv) {
            failed.push({ id, message: "Invoice not found" });
            continue;
          }
          const paid = inv.total.amountMinor - inv.amountDue.amountMinor;
          const blocker =
            invoiceVoidBlocker(inv.status, paid) ??
            (invoiceOrder.has(inv.id)
              ? "This invoice belongs to an order — cancel the order instead"
              : null);
          if (blocker) {
            failed.push({ id, message: blocker });
            continue;
          }
          syncInvoices();
          post(
            "invoice_issued",
            invoiceVoidEntries(
              inv.payerUserId,
              invoiceNet(inv),
              inv.tax.amountMinor,
              inv.total.currency,
            ),
            nowIso(),
            `Void ${inv.number}`,
            { invoiceId: inv.id },
            { actorUserId: u.id },
          );
          const before = auditSnapshot({ status: inv.status });
          inv.status = "void";
          inv.amountDue = money(0, inv.total.currency);
          audit({
            action: "invoice.voided",
            target: { type: "invoice", id: inv.id, label: inv.number, athleteId: inv.athleteId },
            before,
            after: auditSnapshot({ status: inv.status }),
            reason,
            idempotencyKey: input.idempotencyKey,
          });
          ok.push(id);
        }
        return { ...out, ok, failed };
      }),

    remindInvoices: (input) =>
      idempotent("remindInvoices", input.idempotencyKey, () => {
        const u = currentUser();
        needFinance(u, "send invoice reminders");
        const ok: string[] = [];
        const failed: { id: string; message: string }[] = [];
        for (const id of bulkIds(input.invoiceIds)) {
          const inv = world.invoices.find((x) => x.id === id);
          if (!inv) {
            failed.push({ id, message: "Invoice not found" });
            continue;
          }
          if (!["issued", "overdue", "partially_paid"].includes(inv.status)) {
            failed.push({ id, message: "Only an open invoice can be reminded" });
            continue;
          }
          if (remindedOn.get(id) !== today()) {
            remindedOn.set(id, today());
            emit(
              notificationIntent("payments", "payment_due", {
                dedupeKey: `invoice_reminder:${inv.id}:${today()}`,
                recipientUserId: inv.payerUserId,
                title: `Reminder: invoice ${inv.number}`,
                body: `Due ${inv.dueOn}.`,
                createdAt: nowIso(),
                data: {
                  invoiceId: inv.id,
                  amountMinor: inv.amountDue.amountMinor,
                  currency: inv.amountDue.currency,
                  dueOn: inv.dueOn,
                },
              }),
            );
          }
          ok.push(id);
        }
        return { ok, failed };
      }),

    recordInvoicePayment: (input) =>
      idempotent("recordInvoicePayment", input.idempotencyKey, () => {
        const u = currentUser();
        if (
          !roleOf(u) ||
          (!roleCan(roleOf(u), "finance.manage") && !roleCan(roleOf(u), "payments.record_desk"))
        )
          throw new ApiError("permission_denied", "Your role can't record payments");
        if (!MANUAL_PAYMENT_METHODS.includes(input.method))
          throw invalid("method is transfer or cash");
        const reference = input.reference.trim();
        if (!reference) throw invalid("Give the transfer reference or receipt number");
        const inv = world.invoices.find((x) => x.id === input.invoiceId);
        if (!inv) throw notFound("Invoice");
        if (!["issued", "overdue", "partially_paid"].includes(inv.status))
          throw bad("This invoice is not payable");
        const due = inv.amountDue.amountMinor;
        if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0)
          throw invalid("Payment must be a positive whole number of minor units");
        if (input.amountMinor > due) throw bad("That's more than the amount due");
        syncInvoices();
        const cur = inv.total.currency;
        post(
          "desk_payment",
          manualPaymentEntries(inv.payerUserId, input.amountMinor, cur, input.method),
          nowIso(),
          `${input.method === "transfer" ? "Bank transfer" : "Cash"} · ${inv.number} · ${reference}`,
          { invoiceId: inv.id },
          { actorUserId: u.id },
        );
        paidPosted.set(inv.id, (paidPosted.get(inv.id) ?? 0) + input.amountMinor);
        const before = auditSnapshot({ status: inv.status, amountDue: inv.amountDue });
        const left = due - input.amountMinor;
        inv.amountDue = money(left, cur);
        inv.status = left === 0 ? "paid" : "partially_paid";
        if (left === 0) inv.paidOn = today();
        audit({
          action: "invoice.paid",
          target: { type: "invoice", id: inv.id, label: inv.number, athleteId: inv.athleteId },
          before,
          after: auditSnapshot({ status: inv.status, amountDue: inv.amountDue }),
          idempotencyKey: input.idempotencyKey,
        });
        return adminInvoiceRowOf(inv);
      }),

    addPaymentMethod: (input) =>
      idempotent("addPaymentMethod", input.idempotencyKey, () => {
        const u = currentUser();
        const problem = validateCardSetup(input, today());
        if (problem) throw invalid(problem);
        const list = methodsOf(u.id);
        if (list.length >= 5) throw bad("You can save up to 5 payment methods");
        if (list.some((p) => p.providerRef === input.providerRef))
          throw bad("This card is already saved");
        const pm: SavedPaymentMethod = {
          id: `pm_${u.id.slice(4)}_${nid("c").slice(2)}`,
          brand: input.brand,
          last4: input.last4,
          expMonth: input.expMonth,
          expYear: input.expYear,
          isDefault: false,
          provider: "stripe",
          providerRef: input.providerRef,
          autopay: false,
          addedAt: nowIso(),
        };
        const next = withDefault(
          [...list, pm],
          input.makeDefault || list.length === 0 ? pm.id : undefined,
        );
        world.paymentMethods.set(u.id, next);
        return next.find((p) => p.id === pm.id)!;
      }),

    setDefaultPaymentMethod: (input) =>
      idempotent("setDefaultPaymentMethod", input.idempotencyKey, () => {
        const u = currentUser();
        const list = methodsOf(u.id);
        const pm = list.find((p) => p.id === input.paymentMethodId);
        if (!pm) throw notFound("Payment method");
        if (isCardExpired(pm, today())) throw bad("An expired card can't be the default");
        const next = withDefault(list, pm.id).map((p) => ({
          ...p,
          autopay: p.id === pm.id ? p.autopay || list.some((x) => x.autopay) : false,
        }));
        world.paymentMethods.set(u.id, next);
        return next;
      }),

    setAutopay: (input) =>
      idempotent("setAutopay", input.idempotencyKey, () => {
        const u = currentUser();
        const list = methodsOf(u.id);
        const pm = list.find((p) => p.id === input.paymentMethodId);
        if (!pm) throw notFound("Payment method");
        if (input.enabled && isCardExpired(pm, today()))
          throw bad("An expired card can't be used for autopay");
        // One autopay method: switching it on elsewhere turns it off here.
        const next = list.map((p) => ({
          ...p,
          autopay: p.id === pm.id ? input.enabled : input.enabled ? false : p.autopay,
        }));
        world.paymentMethods.set(u.id, next);
        return next;
      }),

    removePaymentMethod: (input) =>
      idempotent("removePaymentMethod", input.idempotencyKey, () => {
        const u = currentUser();
        const list = methodsOf(u.id);
        const pm = list.find((p) => p.id === input.paymentMethodId);
        if (!pm) throw notFound("Payment method");
        if (
          plans.some(
            (p) => p.payerUserId === u.id && p.status === "active" && p.paymentMethodId === pm.id,
          )
        )
          throw bad("This card pays an active payment plan — switch the plan's card first");
        const next = withDefault(list.filter((p) => p.id !== pm.id));
        world.paymentMethods.set(u.id, next);
        return next;
      }),

    // family: orders, payment, refunds, returns, cases ---------------------------------------------
    myOrders: (q) =>
      run(() => {
        const u = currentUser();
        return orders
          .filter(
            (o) => seesOrder(u, o) && o.status !== "draft" && (!q?.status || o.status === q.status),
          )
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map(orderRow);
      }),

    order: (id) =>
      run(() => {
        const u = currentUser();
        const o = orderOr404(u, id, "orders.manage");
        if (o.status === "draft" && !roleOf(u)) throw notFound("Order");
        return orderView(o, u);
      }),

    paymentQuote: (q) =>
      run(() => {
        sync();
        const u = currentUser();
        const inv = invoiceForPayment(u, q);
        const cur = inv.total.currency;
        const usable = usableCredit(remaining(u.id, cur));
        const methods = methodsOf(u.id).filter((p) => !isCardExpired(p, today()));
        return {
          amountDue: inv.amountDue,
          walletUsable: money(usable, cur),
          maxFromWallet: money(Math.min(usable, inv.amountDue.amountMinor), cur),
          methods,
          defaultMethodId: methods.find((p) => p.isDefault)?.id ?? methods[0]?.id ?? null,
        };
      }),

    payWithSplit: (input) =>
      idempotent("payWithSplit", input.idempotencyKey, () => {
        sync();
        const u = currentUser();
        const inv = invoiceForPayment(u, input);
        const res = settle(inv, input.walletMinor, input.paymentMethodId, nowIso());
        return {
          invoice: inv,
          order: res.order ? orderRow(orders.find((o) => o.id === res.order!.id)!) : null,
          fromWallet: res.fromWallet,
          byCard: res.byCard,
          walletBalance: money(walletBalance(txns, u.id, inv.total.currency), inv.total.currency),
        };
      }),

    requestRefund: (input) =>
      idempotent("requestRefund", input.idempotencyKey, () => {
        sync();
        const u = currentUser();
        const o = orderOr404(u, input.orderId);
        if (o.payerUserId !== u.id)
          throw new ApiError("permission_denied", "Only the payer can request a refund");
        if (refunds.some((r) => r.orderId === o.id && r.status === "pending_approval"))
          throw bad("There's already a refund request waiting on this order");
        if (!input.note.trim()) throw invalid("Tell us why — it helps us decide quickly");
        const r = createRefundCore({ ...input, by: u.id, requestedBy: "family", at: nowIso() });
        return refundView(r, u);
      }),

    requestReturn: (input) =>
      idempotent("requestReturn", input.idempotencyKey, () => {
        const u = currentUser();
        const o = orderOr404(u, input.orderId);
        if (o.payerUserId !== u.id)
          throw new ApiError("permission_denied", "Only the payer can request a return");
        const l = o.lines.find((x) => x.id === input.lineId);
        if (!l) throw notFound("Order line");
        const blocker = returnBlocker({
          kind: l.kind,
          returnWindowDays: l.returnWindowDays,
          fulfilledOn: o.fulfilledOn,
          today: today(),
          quantity: input.quantity,
          lineQuantity: l.quantity,
          alreadyReturning: returningQty(l.id),
        });
        if (blocker) throw bad(blocker);
        if (input.resolution === "exchange" && !input.exchangeVariant)
          throw invalid("Choose the size you'd like instead");
        const at = nowIso();
        const r: ReturnRequest = {
          id: nid("rtn") as ReturnId,
          orderId: o.id,
          lineId: l.id,
          payerUserId: u.id,
          itemName: l.description,
          quantity: input.quantity,
          reason: input.reason,
          resolution: input.resolution,
          exchangeVariant: input.exchangeVariant ?? null,
          note: input.note.trim(),
          status: "requested",
          requestedAt: at,
          windowEndsOn: returnWindowEnd(o.fulfilledOn!, l.returnWindowDays!),
          history: [{ status: "requested", at, byUserId: u.id, note: null }],
          refundId: null,
        };
        returns.push(r);
        return returnView(r);
      }),

    myCases: () =>
      run(() => {
        const u = currentUser();
        return cases
          .filter((c) => c.payerUserId === u.id)
          .sort((a, b) => b.openedAt.localeCompare(a.openedAt))
          .map((c) => caseView(c, false));
      }),

    resolutionCase: (id) =>
      run(() => {
        const u = currentUser();
        const { c, staff } = caseOr404(u, id);
        return caseView(c, staff);
      }),

    openCase: (input) =>
      idempotent("openCase", input.idempotencyKey, () => {
        const u = currentUser();
        if (input.subject.trim().length < 4) throw invalid("Add a short subject");
        if (input.description.trim().length < 10)
          throw invalid("Describe what happened (at least 10 characters)");
        if (input.athleteId && !household(u).has(input.athleteId)) throw notFound("Athlete");
        if (input.orderId) {
          const o = orderOr404(u, input.orderId);
          if (o.payerUserId !== u.id) throw notFound("Order");
        }
        const at = nowIso();
        const priority = defaultCasePriority(input.category);
        const c: ResolutionCase = {
          id: nid("cas") as CaseId,
          number: `CASE-${++caseNo}`,
          payerUserId: u.id,
          athleteId: input.athleteId ?? null,
          orderId: input.orderId ?? null,
          category: input.category,
          priority,
          subject: input.subject.trim(),
          description: input.description.trim(),
          status: "open",
          openedAt: at,
          slaDueAt: caseSlaDue(at, priority),
          assigneeUserId: null,
          notes: [],
          outcome: null,
          resolvedAt: null,
        };
        cases.push(c);
        return caseView(c, false);
      }),

    replyToCase: (input) =>
      idempotent("replyToCase", input.idempotencyKey, () => {
        const u = currentUser();
        const { c, staff } = caseOr404(u, input.caseId);
        if (c.status === "closed") throw bad("This case is closed — open a new one");
        if (!input.body.trim()) throw invalid("Write a message");
        c.notes = [
          ...c.notes,
          { at: nowIso(), byUserId: u.id, body: input.body.trim(), internal: false },
        ];
        if (!staff && c.status === "awaiting_family") c.status = "in_progress";
        return caseView(c, staff);
      }),

    freezeMembership: (input) =>
      idempotent("freezeMembership", input.idempotencyKey, () => {
        const u = currentUser();
        const m = world.memberships.find((x) => x.id === input.membershipId);
        if (!m || !household(u).has(m.athleteId)) throw notFound("Membership");
        if (m.payerUserId !== u.id)
          throw new ApiError("permission_denied", "Only the payer can freeze this membership");
        const yearAgo = new Date(now().getTime() - 365 * DAY).toISOString().slice(0, 10);
        const used = freezes
          .filter((f) => f.membershipId === m.id && f.until >= yearAgo)
          .reduce((s, f) => s + freezeDays(f), 0);
        const blocker = freezeBlocker({
          status: m.status,
          from: input.from,
          until: input.until,
          today: today(),
          daysUsedThisYear: used,
          policy: settings.freeze,
        });
        if (blocker) throw bad(blocker);
        if (input.reason.trim().length < 3) throw invalid("Add a reason");
        freezes.push({
          membershipId: m.id,
          from: input.from,
          until: input.until,
          reason: input.reason.trim(),
          requestedAt: nowIso(),
        });
        const ext = extendForFreeze(m.currentPeriodEnd, m.nextBillOn, freezeDays(input));
        m.currentPeriodEnd = ext.periodEnd;
        m.nextBillOn = ext.nextBillOn;
        return m;
      }),

    // console: orders ---------------------------------------------------------------------------
    adminOrders: (q) =>
      run(() => {
        const u = currentUser();
        need(u, "orders.manage", "view orders");
        return orders
          .filter(
            (o) =>
              (!q?.status || o.status === q.status) &&
              (!q?.kind || o.lines.some((l) => l.kind === q.kind)) &&
              (!q?.payerUserId || o.payerUserId === q.payerUserId),
          )
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map((o): AdminOrderRow => ({
            ...orderRow(o),
            scopeName: scopeOf(o.scopeId)?.name ?? "",
            paidFromWallet: o.paidFromWallet,
            paidByCard: o.paidByCard,
            invoiceNumber: invoiceOf(o.invoiceId)?.number ?? null,
            openReturns: returns.filter(
              (r) => r.orderId === o.id && ["requested", "approved", "received"].includes(r.status),
            ).length,
            pendingRefunds: refunds.filter(
              (r) => r.orderId === o.id && r.status === "pending_approval",
            ).length,
          }));
      }),

    adminProducts: () =>
      run(() => {
        need(currentUser(), "orders.manage", "view products");
        return products;
      }),

    adminPayers: () =>
      run(() => {
        need(currentUser(), "orders.manage", "view payers");
        sync();
        const payerIds = new Set([
          ...world.memberships.map((m) => m.payerUserId),
          ...world.guardians.filter((g) => g.isPrimary).map((g) => g.userId),
        ]);
        return [...payerIds]
          .map((id): PayerOption => ({
            ...payerRef(id),
            children: childrenOf(id).map((a) => ({
              id: a as Id<"athlete">,
              name: athleteName(a) ?? a,
            })),
            walletBalance: money(walletBalance(txns, id, reporting), reporting),
          }))
          .sort((a, b) => a.name.localeCompare(b.name));
      }),

    quoteOrder: (draft) =>
      run((): OrderQuote => {
        const u = currentUser();
        need(u, "orders.manage", "create orders");
        const p = priceDraft(draft, today());
        const c = p.currency;
        const shell = { fulfilledOn: null, currency: c, status: "draft" } as unknown as Order;
        return {
          lines: p.lines.map((l, i) => ({
            ...lineView(shell, l),
            returnBlocker: null,
            discountLabel: p.labels[i] ?? null,
          })),
          subtotal: money(p.subtotal, c),
          discount: money(p.discount, c),
          tax: money(p.tax, c),
          total: money(p.total, c),
          currency: c,
          issuer: issuerView(p.scopeId),
          promo: p.promo
            ? { code: p.promo.code, applied: !!p.promo.discount, message: p.promo.message }
            : null,
          problems: p.problems,
        };
      }),

    createOrder: (input) =>
      idempotent("createOrder", input.idempotencyKey, () => {
        const u = currentUser();
        need(u, "orders.manage", "create orders");
        userOr404(input.payerUserId);
        const o = createOrderCore(input, u.id, nowIso());
        audit({
          action: "order.created",
          target: { type: "order", id: o.id, label: o.number },
          after: { number: o.number, status: o.status, payerUserId: o.payerUserId, total: o.total },
          idempotencyKey: input.idempotencyKey,
        });
        if (input.submit)
          emit(
            orderUpdatedIntent({
              recipientUserId: o.payerUserId,
              at: nowIso(),
              orderId: o.id,
              number: o.number,
              status: o.status,
            }),
          );
        return orderView(
          orders.find((x) => x.id === o.id)!,
          u,
        );
      }),

    recordDeskPayment: ({ idempotencyKey, orderId, method, reference }) =>
      idempotent("recordDeskPayment", idempotencyKey, () => {
        const u = currentUser();
        if (!roleCan(roleOf(u), "payments.record_desk"))
          throw new ApiError("permission_denied", "Your role can't take payments at reception");
        if (method !== "cash" && method !== "card_terminal")
          throw invalid("Choose cash or card terminal");
        const ref = reference.trim();
        if (method === "card_terminal" && ref.length < 4)
          throw new ApiError("invalid_argument", "Enter the terminal receipt / approval code", [
            { field: "reference", message: "At least 4 characters from the terminal slip." },
          ]);
        const o = orders.find((x) => x.id === orderId);
        if (!o) throw notFound("Order");
        const inv = invoiceOf(o.invoiceId);
        if (o.status !== "pending_payment" || !inv)
          throw bad("Only an invoiced order awaiting payment can be paid");
        if (
          !["issued", "overdue", "partially_paid"].includes(inv.status) ||
          inv.amountDue.amountMinor <= 0
        )
          throw bad("This invoice is not payable");
        const at = nowIso();
        const due = inv.amountDue.amountMinor;
        const cur = inv.total.currency;
        const before = auditSnapshot({ status: inv.status, amountDue: inv.amountDue });
        post(
          "desk_payment",
          deskPaymentEntries(inv.payerUserId, due, cur, method),
          at,
          `Desk ${method === "cash" ? "cash" : "card terminal"}${ref ? ` (${ref})` : ""} · ${inv.number}`,
          { invoiceId: inv.id, orderId: o.id },
          { actorUserId: u.id },
        );
        inv.amountDue = money(0, cur);
        inv.status = "paid";
        inv.paidOn = at.slice(0, 10);
        const paid = replaceOrder(
          transitionOrder(
            { ...o, paidAtDesk: money((o.paidAtDesk?.amountMinor ?? 0) + due, cur) },
            "paid",
            {
              at,
              byUserId: u.id,
              note: `${method === "cash" ? "Cash" : "Card terminal"} at reception${ref ? ` · ${ref}` : ""}`,
            },
          ),
        );
        audit({
          action: "invoice.paid",
          target: {
            type: "invoice",
            id: inv.id,
            label: inv.number,
            parent: { type: "order", id: o.id },
          },
          before,
          after: {
            status: "paid",
            amountDue: inv.amountDue,
            method,
            reference: ref || null,
            amount: money(due, cur),
          },
          idempotencyKey,
        });
        if (world.users.some((x) => x.id === inv.payerUserId))
          emit(
            notificationIntent("payments", "payment_received", {
              dedupeKey: `payment_received:${inv.id}:${at}`,
              recipientUserId: inv.payerUserId,
              title: "Payment received",
              body: `Thanks — ${inv.number} is paid.`,
              createdAt: at,
              data: {
                invoiceId: inv.id,
                paymentId: `pay_${inv.id.slice(4)}`,
                amountMinor: due,
                currency: cur,
              },
            }),
          );
        return orderView(paid, u);
      }),

    transitionOrders: (input) =>
      idempotent("transitionOrders", input.idempotencyKey, () => {
        const u = currentUser();
        need(u, "orders.manage", "update orders");
        if (!MANUAL_ORDER_TRANSITIONS.includes(input.to))
          throw invalid("Refund states follow refunds — issue a refund instead");
        return bulk(input.orderIds, (id) => {
          const o = orders.find((x) => x.id === id);
          if (!o) throw notFound("Order");
          if (input.to === "cancelled" && amountPaid(o) > 0)
            throw bad("A paid order is refunded, not cancelled");
          if (!canTransitionOrder(o.status, input.to))
            throw bad(
              `Can't go from ${o.status.replace(/_/g, " ")} to ${input.to.replace(/_/g, " ")}`,
            );
          const at = nowIso();
          if (input.to === "pending_payment") submitOrder(o, u.id, at);
          else {
            replaceOrder(
              transitionOrder(o, input.to, { at, byUserId: u.id, note: input.note ?? null }),
            );
            if (input.to === "cancelled") {
              const inv = invoiceOf(o.invoiceId);
              if (inv && inv.status !== "paid") {
                inv.status = "void";
                inv.amountDue = money(0, inv.total.currency);
                // Reverse the receivable: the void mirrors the issue.
                post(
                  "invoice_issued",
                  invoiceIssuedEntries(
                    inv.payerUserId,
                    -invoiceNet(inv),
                    -inv.tax.amountMinor,
                    inv.total.currency,
                  ),
                  at,
                  `Void ${inv.number}`,
                  { invoiceId: inv.id, orderId: o.id },
                  { actorUserId: u.id },
                );
              }
            }
          }
          emit(
            orderUpdatedIntent({
              recipientUserId: o.payerUserId,
              at,
              orderId: o.id,
              number: o.number,
              status: input.to,
            }),
          );
        });
      }),

    // console: refunds ---------------------------------------------------------------------------
    adminRefunds: (q) =>
      run(() => {
        const u = currentUser();
        need(u, "refunds.request", "view refunds");
        return refunds
          .filter((r) => !q?.status || r.status === q.status)
          .sort(
            (a, b) =>
              (a.status === "pending_approval" ? 0 : 1) -
                (b.status === "pending_approval" ? 0 : 1) ||
              b.requestedAt.localeCompare(a.requestedAt),
          )
          .map((r) => refundView(r, u));
      }),

    issueRefund: (input) =>
      idempotent("issueRefund", input.idempotencyKey, () => {
        sync();
        const u = currentUser();
        need(u, "refunds.request", "issue refunds");
        if (input.orderId) orderOr404(u, input.orderId);
        if (!input.note.trim()) throw invalid("Add a note for the audit log");
        const r = createRefundCore({ ...input, by: u.id, requestedBy: "staff", at: nowIso() });
        audit({
          action: "refund.issued",
          target: auditRefundTarget(r),
          after: {
            amount: r.amount,
            destination: r.destination,
            reason: r.reason,
            status: r.status,
          },
          reason: input.note,
          idempotencyKey: input.idempotencyKey,
        });
        return refundView(r, u);
      }),

    decideRefunds: (input) =>
      idempotent("decideRefunds", input.idempotencyKey, () => {
        sync();
        const u = currentUser();
        need(u, "invoices.refund", "approve refunds");
        if (!input.approve && !input.note?.trim())
          throw invalid("Say why the refund is declined — the family sees it");
        return bulk(input.refundIds, (id) => {
          const r = refunds.find((x) => x.id === id);
          if (!r) throw notFound("Refund");
          const before = { status: r.status };
          decideRefundCore(r, input.approve, u, input.note?.trim() || null, nowIso());
          audit({
            action: "refund.decided",
            target: auditRefundTarget(r),
            before,
            after: { status: r.status },
            reason: input.note?.trim() || null,
            idempotencyKey: input.idempotencyKey,
          });
        });
      }),

    // console: returns ---------------------------------------------------------------------------
    adminReturns: (q) =>
      run(() => {
        need(currentUser(), "returns.manage", "view returns");
        return returns
          .filter((r) => !q?.status || r.status === q.status)
          .sort((a, b) => b.requestedAt.localeCompare(a.requestedAt))
          .map(returnView);
      }),

    advanceReturns: (input) =>
      idempotent("advanceReturns", input.idempotencyKey, () => {
        sync();
        const u = currentUser();
        need(u, "returns.manage", "process returns");
        if (input.to === "rejected" && !input.note?.trim())
          throw invalid("Say why the return is declined");
        return bulk(input.returnIds, (id) => {
          const r = returns.find((x) => x.id === id);
          if (!r) throw notFound("Return");
          if (!canTransitionReturn(r.status, input.to))
            throw bad(`Can't go from ${r.status} to ${input.to}`);
          if (input.to === "refunded" && r.resolution !== "refund")
            throw bad("This return was asked as an exchange");
          if (input.to === "exchanged" && r.resolution !== "exchange")
            throw bad("This return was asked as a refund");
          const at = nowIso();
          if (input.to === "refunded") {
            const o = orders.find((x) => x.id === r.orderId)!;
            const l = o.lines.find((x) => x.id === r.lineId)!;
            const lineGross = l.net.amountMinor + l.tax.amountMinor;
            const amount = Math.round((lineGross * r.quantity) / l.quantity);
            const refund = createRefundCore({
              orderId: o.id,
              amountMinor: Math.min(
                amount,
                refundableMinor(
                  amountPaid(o),
                  refunds.filter((x) => x.orderId === o.id),
                ),
              ),
              destination: "card",
              reason: "kit_return",
              note: `Return of ${r.itemName}`,
              returnId: r.id,
              by: u.id,
              requestedBy: "staff",
              at,
              preApproved: true,
            });
            r.refundId = refund.id;
          }
          r.status = input.to;
          r.history = [
            ...r.history,
            { status: input.to, at, byUserId: u.id, note: input.note?.trim() || null },
          ];
          emit(
            returnUpdatedIntent({
              recipientUserId: r.payerUserId,
              at,
              returnId: r.id,
              orderId: r.orderId,
              status: input.to,
              item: r.itemName,
            }),
          );
        });
      }),

    // console: disputes --------------------------------------------------------------------------
    adminDisputes: () =>
      run(() => {
        need(currentUser(), "disputes.manage", "view disputes");
        return disputes
          .slice()
          .sort((a, b) => a.evidenceDueBy.localeCompare(b.evidenceDueBy))
          .map(disputeView);
      }),

    addDisputeEvidence: (input) =>
      idempotent("addDisputeEvidence", input.idempotencyKey, () => {
        const u = currentUser();
        need(u, "disputes.manage", "manage disputes");
        const d = disputes.find((x) => x.id === input.disputeId);
        if (!d) throw notFound("Dispute");
        if (d.status !== "needs_response")
          throw bad("Evidence can only be added while a response is due");
        if (!input.name.trim()) throw invalid("Name the file");
        d.evidence = [
          ...d.evidence,
          { kind: input.kind, name: input.name.trim(), addedAt: nowIso(), addedByUserId: u.id },
        ];
        return disputeView(d);
      }),

    submitDisputeEvidence: (input) =>
      idempotent("submitDisputeEvidence", input.idempotencyKey, () => {
        const u = currentUser();
        need(u, "disputes.manage", "manage disputes");
        const d = disputes.find((x) => x.id === input.disputeId);
        if (!d) throw notFound("Dispute");
        const blocker = disputeSubmitBlocker(d, now());
        if (blocker) throw bad(blocker);
        d.status = "under_review";
        d.submittedAt = nowIso();
        return disputeView(d);
      }),

    acceptDisputes: (input) =>
      idempotent("acceptDisputes", input.idempotencyKey, () => {
        const u = currentUser();
        need(u, "disputes.manage", "manage disputes");
        return bulk(input.disputeIds, (id) => {
          const d = disputes.find((x) => x.id === id);
          if (!d) throw notFound("Dispute");
          if (!canTransitionDispute(d.status, "accepted"))
            throw bad("Only a dispute awaiting a response can be accepted");
          d.status = "accepted";
          d.closedAt = nowIso();
        });
      }),

    // console: cases -----------------------------------------------------------------------------
    adminCases: (q) =>
      run(() => {
        need(currentUser(), "cases.manage", "view cases");
        const rank = { breached: 0, at_risk: 1, on_track: 2, met: 3 } as const;
        return cases
          .filter(
            (c) =>
              (!q?.status || c.status === q.status) &&
              (!q?.assigneeUserId || c.assigneeUserId === q.assigneeUserId),
          )
          .map((c) => caseView(c, true))
          .sort(
            (a, b) => rank[a.sla.state] - rank[b.sla.state] || a.slaDueAt.localeCompare(b.slaDueAt),
          );
      }),

    adminAssignees: () =>
      run(() => {
        need(currentUser(), "cases.manage", "assign cases");
        return [...world.consoleRoles.entries()].map(([userId, role]) => ({
          userId: userId as Id<"user">,
          name: nameOf(userId),
          role,
        }));
      }),

    createCase: (input) =>
      idempotent("createCase", input.idempotencyKey, () => {
        const u = currentUser();
        need(u, "cases.manage", "open cases");
        userOr404(input.payerUserId);
        if (input.subject.trim().length < 4) throw invalid("Add a short subject");
        if (input.description.trim().length < 10)
          throw invalid("Describe the complaint (at least 10 characters)");
        if (input.assigneeUserId && !world.consoleRoles.has(input.assigneeUserId))
          throw invalid("Assign to a console user");
        const at = nowIso();
        const priority = input.priority ?? defaultCasePriority(input.category);
        const c: ResolutionCase = {
          id: nid("cas") as CaseId,
          number: `CASE-${++caseNo}`,
          payerUserId: input.payerUserId,
          athleteId: input.athleteId ?? null,
          orderId: input.orderId ?? null,
          category: input.category,
          priority,
          subject: input.subject.trim(),
          description: input.description.trim(),
          status: input.assigneeUserId ? "in_progress" : "open",
          openedAt: at,
          slaDueAt: caseSlaDue(at, priority),
          assigneeUserId: input.assigneeUserId ?? null,
          notes: [],
          outcome: null,
          resolvedAt: null,
        };
        cases.push(c);
        return caseView(c, true);
      }),

    updateCase: (input) =>
      idempotent("updateCase", input.idempotencyKey, () => {
        sync();
        const u = currentUser();
        need(u, "cases.manage", "update cases");
        const c = cases.find((x) => x.id === input.caseId);
        if (!c) throw notFound("Case");
        const at = nowIso();
        if (input.assigneeUserId !== undefined) {
          if (input.assigneeUserId && !world.consoleRoles.has(input.assigneeUserId))
            throw invalid("Assign to a console user");
          c.assigneeUserId = input.assigneeUserId;
        }
        if (input.priority && input.priority !== c.priority) {
          c.priority = input.priority;
          c.slaDueAt = caseSlaDue(c.openedAt, input.priority);
        }
        if (input.note?.body.trim())
          c.notes = [
            ...c.notes,
            { at, byUserId: u.id, body: input.note.body.trim(), internal: input.note.internal },
          ];
        if (input.status && input.status !== c.status) {
          const outcome = input.outcome ?? c.outcome;
          const blocker = caseTransitionBlocker(c, input.status, outcome);
          if (blocker) throw bad(blocker);
          if (input.status === "resolved" && input.outcome) {
            const o = input.outcome;
            if (o.kind === "credit" && o.amount) {
              if (!can(u, "wallet.adjust"))
                throw new ApiError("permission_denied", "Your role can't add wallet credit");
              const g = grantCredit({
                payerUserId: c.payerUserId,
                amountMinor: o.amount.amountMinor,
                currency: o.amount.currency,
                source: "manual_adjustment",
                reason: `${c.number}: ${o.summary}`,
                expiresOn: null,
                actor: u.id,
                at,
              });
              emit(
                walletCreditIntent({
                  recipientUserId: c.payerUserId,
                  at,
                  grantId: g.id,
                  amount: o.amount,
                  reason: o.summary,
                  expiresOn: null,
                }),
              );
            }
            if (o.kind === "refund" && o.amount) {
              if (!c.orderId)
                throw bad("Link the case to an order to refund it, or resolve with credit");
              createRefundCore({
                orderId: c.orderId,
                amountMinor: o.amount.amountMinor,
                destination: "card",
                reason: "service_quality",
                note: `${c.number}: ${o.summary}`,
                by: u.id,
                requestedBy: "staff",
                at,
              });
            }
            c.outcome = o;
            c.resolvedAt = at;
          }
          if (input.status === "in_progress" && c.status === "resolved") {
            c.resolvedAt = null;
          }
          c.status = input.status;
          emit(
            caseUpdatedIntent({
              recipientUserId: c.payerUserId,
              at,
              caseId: c.id,
              number: c.number,
              status: c.status,
            }),
          );
        }
        return caseView(c, true);
      }),

    assignCases: (input) =>
      idempotent("assignCases", input.idempotencyKey, () => {
        const u = currentUser();
        need(u, "cases.manage", "assign cases");
        if (input.assigneeUserId && !world.consoleRoles.has(input.assigneeUserId))
          throw invalid("Assign to a console user");
        return bulk(input.caseIds, (id) => {
          const c = cases.find((x) => x.id === id);
          if (!c) throw notFound("Case");
          if (c.status === "closed") throw bad("Closed cases can't be reassigned");
          c.assigneeUserId = input.assigneeUserId;
          if (c.status === "open" && input.assigneeUserId) c.status = "in_progress";
        });
      }),

    // console: wallets ---------------------------------------------------------------------------
    adminWallets: () =>
      run(() => {
        need(currentUser(), "refunds.request", "view wallets");
        sync();
        const soon = new Date(now().getTime() + 30 * DAY).toISOString().slice(0, 10);
        const payers = new Set([
          ...grants.map((g) => g.payerUserId),
          ...txns.flatMap((t) =>
            t.entries.filter((e) => e.account.startsWith("wallet:")).map((e) => e.account.slice(7)),
          ),
        ]);
        return [...payers]
          .map((id): WalletRow => {
            const rem = remaining(id, reporting);
            const last = txns
              .filter((t) => t.entries.some((e) => e.account === `wallet:${id}`))
              .at(-1);
            return {
              payer: payerRef(id),
              balance: money(walletBalance(txns, id, reporting), reporting),
              usable: money(usableCredit(rem), reporting),
              expiringSoon: money(
                rem
                  .filter((g) => !g.expired && g.expiresOn && g.expiresOn <= soon)
                  .reduce((s, g) => s + g.remainingMinor, 0),
                reporting,
              ),
              grants: rem.filter((g) => g.remainingMinor > 0 && !g.expired).length,
              lastActivityAt: last?.at ?? null,
            };
          })
          .sort((a, b) => b.balance.amountMinor - a.balance.amountMinor);
      }),

    adminWalletActivity: (q) =>
      run(() => {
        need(currentUser(), "refunds.request", "view wallets");
        sync();
        return txns
          .filter((t) =>
            t.entries.some(
              (e) =>
                e.account.startsWith("wallet:") &&
                (!q?.payerUserId || e.account === `wallet:${q.payerUserId}`),
            ),
          )
          .map((t): WalletActivityRow => {
            const e = t.entries.find((x) => x.account.startsWith("wallet:"))!;
            const g = grants.find((x) => x.id === t.ref?.grantId);
            return {
              id: t.id,
              at: t.at,
              payer: payerRef(e.account.slice(7)),
              kind: t.kind,
              source: g?.source ?? (t.kind === "refund_to_wallet" ? "refund" : null),
              amount: money(-e.amountMinor, e.currency),
              reason: t.memo,
              expiresOn: t.kind === "credit_expiry" ? null : (g?.expiresOn ?? null),
              actorName: t.actorUserId ? nameOf(t.actorUserId) : null,
            };
          })
          .sort((a, b) => b.at.localeCompare(a.at));
      }),

    adminWallet: (payerUserId) =>
      run(() => {
        need(currentUser(), "refunds.request", "view wallets");
        userOr404(payerUserId);
        sync();
        return { ...walletView(payerUserId), payer: payerRef(payerUserId) };
      }),

    adjustWallet: (input) =>
      idempotent("adjustWallet", input.idempotencyKey, () => {
        sync();
        const u = currentUser();
        need(u, "wallet.adjust", "adjust wallets");
        userOr404(input.payerUserId);
        const cur = reporting;
        const bal = walletBalance(txns, input.payerUserId, cur);
        const usable = usableCredit(remaining(input.payerUserId, cur));
        const problem = checkWalletAdjustment({
          amountMinor: input.amountMinor,
          reason: input.reason,
          balanceMinor: Math.min(bal, usable),
          expiresOn: input.expiresOn ?? null,
          today: today(),
        });
        if (problem)
          throw new ApiError("invalid_argument", problem, [
            { field: input.reason.trim().length < 5 ? "reason" : "amountMinor", message: problem },
          ]);
        const at = nowIso();
        if (input.amountMinor > 0) {
          const expiresOn =
            input.expiresOn ??
            (input.source === "make_up" && settings.makeUpCreditExpiryDays !== null
              ? new Date(now().getTime() + settings.makeUpCreditExpiryDays * DAY)
                  .toISOString()
                  .slice(0, 10)
              : null);
          const g = grantCredit({
            payerUserId: input.payerUserId,
            amountMinor: input.amountMinor,
            currency: cur,
            source: input.source,
            reason: input.reason.trim(),
            expiresOn,
            actor: u.id,
            at,
          });
          emit(
            walletCreditIntent({
              recipientUserId: input.payerUserId,
              at,
              grantId: g.id,
              amount: money(input.amountMinor, cur),
              reason: input.reason.trim(),
              expiresOn,
            }),
          );
        } else {
          const amt = -input.amountMinor;
          post(
            "wallet_adjustment",
            creditGrantEntries(input.payerUserId, input.amountMinor, cur, "adjustments"),
            at,
            input.reason.trim(),
            null,
            {
              allocations: allocateCredit(remaining(input.payerUserId, cur), amt),
              actorUserId: u.id,
            },
          );
        }
        const t = txns.at(-1)!;
        const g = grants.find((x) => x.id === t.ref?.grantId);
        audit({
          action: "wallet.adjusted",
          target: { type: "wallet", id: input.payerUserId, label: nameOf(input.payerUserId) },
          after: {
            amount: money(input.amountMinor, cur),
            source: input.source,
            expiresOn: g?.expiresOn ?? null,
          },
          reason: input.reason,
          idempotencyKey: input.idempotencyKey,
        });
        return {
          id: t.id,
          at,
          payer: payerRef(input.payerUserId),
          kind: t.kind,
          source: g?.source ?? input.source,
          amount: money(input.amountMinor, cur),
          reason: input.reason.trim(),
          expiresOn: g?.expiresOn ?? null,
          actorName: nameOf(u.id),
        };
      }),

    adminLedgerSummary: () =>
      run(() => {
        need(currentUser(), "refunds.request", "view the ledger");
        sync();
        const tb = trialBalance(txns, reporting);
        const accounts = [...tb.entries()]
          .reduce<Map<string, number>>((m, [acc, v]) => {
            const key = acc.startsWith("wallet:")
              ? "wallet:*"
              : acc.startsWith("receivable:")
                ? "receivable:*"
                : acc;
            m.set(key, (m.get(key) ?? 0) + v);
            return m;
          }, new Map())
          .entries();
        const list = [...accounts].map(([account, v]) => ({
          account: account as LedgerAccount,
          balance: money(v, reporting),
        }));
        return {
          currency: reporting,
          accounts: list,
          net: money(
            [...tb.values()].reduce((s, v) => s + v, 0),
            reporting,
          ),
          transactions: txns.length,
        };
      }),

    // console: discounts -------------------------------------------------------------------------
    adminDiscounts: () =>
      run(() => {
        need(currentUser(), "orders.manage", "view discounts");
        return discounts
          .slice()
          .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
      }),

    upsertDiscount: (input) =>
      idempotent("upsertDiscount", input.idempotencyKey, () => {
        const u = currentUser();
        need(u, "discounts.manage", "manage discounts");
        const { idempotencyKey: _k, id, ...draft } = input;
        const clean = { ...draft, code: draft.code ? normalizePromoCode(draft.code) : null };
        const errs = validateDiscount(clean);
        if (clean.code && discounts.some((d) => d.code === clean.code && d.id !== id))
          errs.push({ field: "code", message: "That code is already in use" });
        if (errs.length) throw new ApiError("invalid_argument", errs[0]!.message, errs);
        if (id) {
          const d = discounts.find((x) => x.id === id);
          if (!d) throw notFound("Discount");
          const before = auditSnapshot(d);
          Object.assign(d, clean);
          audit({
            action: "discount.saved",
            target: { type: "discount", id: d.id, label: d.code ?? d.name },
            before,
            after: d,
            ignore: ["redemptions"],
            idempotencyKey: input.idempotencyKey,
          });
          return d;
        }
        const d: Discount = {
          ...clean,
          id: nid("dsc") as DiscountId,
          redemptions: 0,
          createdAt: nowIso(),
        };
        discounts.push(d);
        audit({
          action: "discount.saved",
          target: { type: "discount", id: d.id, label: d.code ?? d.name },
          before: null,
          after: d,
          ignore: ["redemptions", "createdAt"],
          idempotencyKey: input.idempotencyKey,
        });
        return d;
      }),

    setDiscountsActive: (input) =>
      idempotent("setDiscountsActive", input.idempotencyKey, () => {
        need(currentUser(), "discounts.manage", "manage discounts");
        return bulk(input.ids, (id) => {
          const d = discounts.find((x) => x.id === id);
          if (!d) throw notFound("Discount");
          d.active = input.active;
        });
      }),

    // console: payment plans & dunning ---------------------------------------------------------------
    adminPaymentPlans: () =>
      run(() => {
        need(currentUser(), "orders.manage", "view payment plans");
        return plans.map((p0): PaymentPlanView => {
          const p = refreshPlan(p0, today());
          Object.assign(p0, p);
          const next = p.instalments.find((i) => i.status !== "paid");
          return {
            ...p,
            payer: payerRef(p.payerUserId),
            invoiceNumber: invoiceOf(p.invoiceId)?.number ?? null,
            paidMinor: p.instalments
              .filter((i) => i.status === "paid")
              .reduce((s, i) => s + i.amount.amountMinor, 0),
            nextDue: next ? { dueOn: next.dueOn, amount: next.amount } : null,
          };
        });
      }),

    createPaymentPlan: (input) =>
      idempotent("createPaymentPlan", input.idempotencyKey, () => {
        const u = currentUser();
        need(u, "payment_plans.manage", "set up payment plans");
        const inv = invoiceOf(input.invoiceId);
        if (!inv) throw notFound("Invoice");
        if (!["issued", "overdue", "partially_paid"].includes(inv.status))
          throw bad("Only an open invoice can go on a plan");
        if (plans.some((p) => p.invoiceId === inv.id && p.status === "active"))
          throw bad("This invoice already has an active plan");
        if (input.count > settings.maxInstalments)
          throw invalid(`At most ${settings.maxInstalments} instalments`);
        if (input.firstDueOn < today()) throw invalid("The first instalment can't be in the past");
        let instalments;
        try {
          instalments = scheduleInstalments(
            inv.amountDue,
            input.count,
            input.firstDueOn,
            input.interval,
          );
        } catch (e) {
          throw invalid(e instanceof Error ? e.message : "Invalid plan");
        }
        const pm = methodsOf(inv.payerUserId).find((p) => p.isDefault) ?? null;
        if (input.autopay && !pm) throw bad("The payer has no saved card for autopay");
        const p: PaymentPlan = {
          id: nid("ipl") as PaymentPlanId,
          payerUserId: inv.payerUserId,
          invoiceId: inv.id,
          orderId: invoiceOrder.get(inv.id) ?? null,
          description: inv.lines[0]?.description ?? inv.number,
          total: inv.amountDue,
          instalments,
          autopay: input.autopay,
          paymentMethodId: input.autopay ? pm!.id : null,
          status: "active",
          createdAt: nowIso(),
        };
        plans.push(p);
        return {
          ...p,
          payer: payerRef(p.payerUserId),
          invoiceNumber: inv.number,
          paidMinor: 0,
          nextDue: { dueOn: instalments[0]!.dueOn, amount: instalments[0]!.amount },
        };
      }),

    cancelPaymentPlans: (input) =>
      idempotent("cancelPaymentPlans", input.idempotencyKey, () => {
        need(currentUser(), "payment_plans.manage", "cancel payment plans");
        return bulk(input.planIds, (id) => {
          const p = plans.find((x) => x.id === id);
          if (!p) throw notFound("Payment plan");
          if (p.status === "completed" || p.status === "cancelled")
            throw bad(`This plan is already ${p.status}`);
          p.status = "cancelled";
        });
      }),

    adminDunning: () =>
      run(() => {
        need(currentUser(), "orders.manage", "view dunning");
        const t = today();
        return world.invoices
          .filter(
            (i) =>
              ["issued", "overdue", "partially_paid"].includes(i.status) &&
              i.amountDue.amountMinor > 0 &&
              i.dueOn <= new Date(now().getTime() + 3 * DAY).toISOString().slice(0, 10),
          )
          .filter((i) => !plans.some((p) => p.invoiceId === i.id && p.status === "active"))
          .map((i): DunningRow => {
            const autopay = methodsOf(i.payerUserId).some((p) => p.autopay);
            return {
              invoiceId: i.id,
              invoiceNumber: i.number,
              payer: payerRef(i.payerUserId),
              athleteName: athleteName(i.athleteId) ?? "",
              amountDue: i.amountDue,
              dueOn: i.dueOn,
              autopay,
              state: dunningState(i.dueOn, t, settings.dunning, autopay),
            };
          })
          .sort((a, b) => b.state.daysOverdue - a.state.daysOverdue);
      }),

    // console: settings -------------------------------------------------------------------------
    commerceSettings: () =>
      run(() => {
        const u = currentUser();
        if (!roleOf(u))
          throw new ApiError("permission_denied", "This account has no console access");
        return settingsView(u);
      }),

    updateCommerceSettings: (input) =>
      idempotent("updateCommerceSettings", input.idempotencyKey, () => {
        const u = currentUser();
        need(u, "discounts.manage", "change billing settings");
        const p = input.patch;
        const errs: { field: string; message: string }[] = [];
        const int = (v: number) => Number.isInteger(v) && v >= 0;
        if (p.refundApprovalThreshold && !int(p.refundApprovalThreshold.amountMinor))
          errs.push({ field: "refundApprovalThreshold", message: "Whole minor units ≥ 0" });
        if (
          p.sibling &&
          (!int(p.sibling.secondChildBps) ||
            !int(p.sibling.thirdPlusBps) ||
            p.sibling.secondChildBps > 5000 ||
            p.sibling.thirdPlusBps > 5000)
        )
          errs.push({ field: "sibling", message: "Sibling discounts are 0–50%" });
        if (
          p.freeze &&
          (p.freeze.minDays < 1 ||
            p.freeze.maxDays < p.freeze.minDays ||
            p.freeze.maxDaysPerYear < p.freeze.maxDays)
        )
          errs.push({ field: "freeze", message: "Min ≤ max ≤ yearly allowance" });
        if (p.dunning && (p.dunning.suspendAfterDays < 3 || p.dunning.suspendAfterDays > 90))
          errs.push({ field: "dunning", message: "Suspend after 3–90 days" });
        if (p.maxInstalments !== undefined && (p.maxInstalments < 2 || p.maxInstalments > 12))
          errs.push({ field: "maxInstalments", message: "2–12 instalments" });
        if (
          p.makeUpCreditExpiryDays !== undefined &&
          p.makeUpCreditExpiryDays !== null &&
          (p.makeUpCreditExpiryDays < 7 || p.makeUpCreditExpiryDays > 730)
        )
          errs.push({ field: "makeUpCreditExpiryDays", message: "7–730 days, or never" });
        if (errs.length) throw new ApiError("invalid_argument", errs[0]!.message, errs);
        const settingsBefore = auditSnapshot(settings);
        Object.assign(settings, structuredClone(p));
        if (p.refundApprovalThreshold)
          settings.refundApprovalThreshold = money(
            p.refundApprovalThreshold.amountMinor,
            reporting,
          );
        audit({
          action: "settings.updated",
          target: { type: "settings", id: "billing", label: "Billing & invoicing" },
          before: settingsBefore,
          after: settings,
          idempotencyKey: input.idempotencyKey,
        });
        return settingsView(u);
      }),

    invoicingSettings: () =>
      run(() => {
        const u = currentUser();
        if (!roleOf(u))
          throw new ApiError("permission_denied", "This account has no console access");
        return invoicingView(u);
      }),

    updateZatcaProfile: (input) =>
      idempotent("updateZatcaProfile", input.idempotencyKey, () => {
        const u = currentUser();
        need(u, "tax.manage", "change tax settings");
        const e = entities.find((x) => x.id === input.profile.entityId);
        if (!e) throw notFound("Business entity");
        if (taxRegimeFor(e.country).eInvoicing !== "zatca")
          throw bad("ZATCA applies to Saudi entities only");
        const p = input.profile;
        const errs: { field: string; message: string }[] = [];
        if (!/^[A-Z0-9]{2,6}$/.test(p.invoicePrefix))
          errs.push({ field: "invoicePrefix", message: "2–6 capital letters or digits" });
        if (!Number.isInteger(p.nextIcv) || p.nextIcv < 1)
          errs.push({ field: "nextIcv", message: "A positive whole number" });
        const prev = zatca.get(e.id);
        if (prev && p.nextIcv < prev.nextIcv)
          errs.push({ field: "nextIcv", message: "The invoice counter can only go up" });
        if (p.address.country !== "SA")
          errs.push({ field: "address.country", message: "A Saudi national address is required" });
        if (errs.length) throw new ApiError("invalid_argument", errs[0]!.message, errs);
        zatca.set(e.id, structuredClone(p));
        return invoicingView(u);
      }),

    zatcaPreview: (q) =>
      run(() => {
        const u = currentUser();
        need(u, "orders.manage", "preview tax invoices");
        const o = q.orderId
          ? (orders.find((x) => x.id === q.orderId) ?? null)
          : q.invoiceId
            ? (orders.find((x) => x.invoiceId === q.invoiceId) ?? null)
            : null;
        const inv = invoiceOf(o?.invoiceId ?? q.invoiceId ?? null);
        if (!inv) throw notFound("Invoice");
        const scopeId = o?.scopeId ?? defaultScopeFor(inv.payerUserId);
        const issuer = issuerFor(scopeId);
        if (!issuer || issuer.regime.eInvoicing !== "zatca")
          return {
            ready: false,
            missing: ["This invoice isn't issued by a Saudi entity — ZATCA doesn't apply"],
            data: null,
          };
        const profile = zatca.get(issuer.entity.id);
        const seller = zatcaParty(issuer.entity);
        const missing = [
          ...(profile?.enabled ? [] : ["Enable ZATCA e-invoicing for this entity"]),
          ...zatcaReadiness(seller),
        ];
        const data = buildZatcaInvoice({
          uuid: `00000000-0000-4000-8000-${inv.id.replace(/\D/g, "").padStart(12, "0").slice(-12)}`,
          number: `${profile?.invoicePrefix ?? "INV"}-${inv.number.replace(/\D/g, "")}`,
          kind: profile?.defaultKind ?? "simplified",
          typeCode: 388,
          issuedAt: `${inv.issuedOn}T09:00:00Z`,
          icv: profile?.nextIcv ?? 1,
          currency: inv.total.currency,
          seller,
          buyer: null,
          rateBps: issuer.regime.rateBps,
          lines: o
            ? o.lines.map((l) => ({
                name: l.description,
                quantity: l.quantity,
                unitMinor: l.unit.amountMinor,
                discountMinor: l.discount.amountMinor,
              }))
            : inv.lines.map((l) => ({
                name: l.description,
                quantity: l.quantity,
                unitMinor: l.unit.amountMinor,
                discountMinor: 0,
              })),
        });
        return { ready: missing.length === 0, missing, data };
      }),
  };

  return {
    methods,
    /** Facilities: bill a member's hire through an order (`submit` → pending_payment). */
    placeOrder: (d: OrderDraft & { submit: boolean }, actor: Id<"user">): Order =>
      createOrderCore(d, actor, nowIso()),
    /** Facilities: cancel an unpaid order when its hire is cancelled (voids its invoice). */
    cancelUnpaidOrder: (orderId: string, actor: Id<"user">, note: string): Order | null => {
      const o = orders.find((x) => x.id === orderId);
      if (!o || amountPaid(o) > 0 || !canTransitionOrder(o.status, "cancelled")) return null;
      const at = nowIso();
      const next = replaceOrder(transitionOrder(o, "cancelled", { at, byUserId: actor, note }));
      const inv = invoiceOf(o.invoiceId);
      if (inv && inv.status !== "paid") {
        inv.status = "void";
        inv.amountDue = money(0, inv.total.currency);
        post(
          "invoice_issued",
          invoiceIssuedEntries(
            inv.payerUserId,
            -invoiceNet(inv),
            -inv.tax.amountMinor,
            inv.total.currency,
          ),
          at,
          `Void ${inv.number}`,
          { invoiceId: inv.id, orderId: o.id },
          { actorUserId: actor },
        );
      }
      return next;
    },
    /** Test hooks. */
    ledger: () => txns as readonly LedgerTransaction[],
    /** The one ledger, for finance ops (expenses + payroll) to post into and read. */
    postLedger: post,
    syncLedger: () => sync(),
    grants: () => grants as readonly CreditGrant[],
    orders: () => orders as readonly Order[],
  };
}
