import type { ChildSummary, FamilyOverview } from "../client";
import type { OrderView } from "../money/commerce";
import type { HttpRoutes, RouteContext } from "./routes";

/*
 * The money lane's slice of the method map (BE-1): invoices, payments, memberships, plans,
 * wallets & credit, orders, refunds, returns, discounts and the family home's billing half.
 * Spread into `HTTP_ROUTES` (routes.ts) — its own file so parallel lanes don't edit one table.
 * Same rules as routes.ts; the contract scenarios (`owner-billing`, `family-billing`) check the
 * shapes against the recorded backend.
 *
 * Switch:
 *   - "commerce"      the pilot's money screens — switched on in DEFAULT_HTTP_SERVICES;
 *   - disputes, resolution cases and payment plans (reads + writes) and the ZATCA preview are on
 *     with "commerce" too (they were "commerce-ops" until 2026-10-03; the pilot hides the screens).
 *
 * No endpoint yet: adminAssignees, assignCases, adminDunning (wire differs), invoicingSettings.
 */

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;
/** Contract inputs use readonly arrays; the generated params are mutable — same fields. */
const w = <T>(v: T) => v as Writable<T>;
type Writable<T> = T extends string | number | boolean | null | undefined
  ? T
  : T extends readonly (infer U)[]
    ? Writable<U>[]
    : T extends object
      ? { -readonly [K in keyof T]: Writable<T[K]> }
      : T;

const DAY_MS = 86_400_000;

/** A client result read as the contract's view. The services answer with these shapes; the Encore types only differ in brand names. */
const view = <T>(v: unknown): T => v as T;

/** `family()` = people's half (children, household) + commerce's (memberships, invoices, cards). */
async function family(c: RouteContext): Promise<FamilyOverview> {
  const [ppl, bill] = await Promise.all([c.enc.people.family(), c.enc.commerce.familyBilling()]);
  const now = c.now();
  const from = new Date(now).toISOString();
  const to = new Date(now + 30 * DAY_MS).toISOString();
  const children = await Promise.all(
    ppl.children.map(async (ch): Promise<ChildSummary> => {
      const athleteId = ch.athlete.id;
      const m = bill.memberships.find((x) => x.athleteId === athleteId) ?? null;
      const [events, rate] = await Promise.all([
        c.enc.scheduling
          .events({ view: "family", athleteId, from, to })
          .then((r) => r.items)
          .catch(() => []),
        c.enc.attendance
          .athleteAttendance(athleteId, {})
          .then((r) => r.rate)
          .catch(() => null),
      ]);
      return {
        ...view<ChildSummary>(ch),
        membership: view<ChildSummary["membership"]>(m),
        isPayer: m ? m.youPay : ch.isPayer,
        nextEvent: view<ChildSummary["nextEvent"]>(events[0] ?? null),
        attendanceRate: rate,
      };
    }),
  );
  return wire<FamilyOverview>({
    children,
    guardians: ppl.guardians,
    openInvoices: bill.openInvoices,
    paymentMethods: bill.paymentMethods,
  });
}

export const MONEY_ROUTES: HttpRoutes = {
  // --- family: home, invoices, paying, memberships ------------------------------------------------
  family: {
    service: "commerce",
    endpoint: "GET /people/family + GET /commerce/family",
    impl: (c) => () => family(c),
  },
  invoices: {
    service: "commerce",
    endpoint: "GET /commerce/family/invoices",
    impl: (c) => async (q) =>
      wire((await c.enc.commerce.familyInvoices({ status: q?.status })).invoices),
  },
  invoice: {
    service: "commerce",
    endpoint: "GET /commerce/family/invoices/:id",
    impl: (c) => (id) => wire(c.enc.commerce.familyInvoice(id)),
  },
  payInvoice: {
    service: "commerce",
    endpoint: "POST /commerce/pay",
    impl: (c) => async (i) =>
      wire(
        (
          await c.enc.commerce.payWithSplit({
            idempotencyKey: i.idempotencyKey,
            invoiceId: i.invoiceId,
            walletMinor: 0,
            paymentMethodId: i.paymentMethodId,
          })
        ).invoice,
      ),
  },
  payWithSplit: {
    service: "commerce",
    endpoint: "POST /commerce/pay",
    impl: (c) => (i) => wire(c.enc.commerce.payWithSplit(w(i))),
  },
  paymentQuote: {
    service: "commerce",
    endpoint: "GET /commerce/payment-quote",
    impl: (c) => (i) => wire(c.enc.commerce.paymentQuote(w(i))),
  },
  updateMembership: {
    service: "commerce",
    endpoint: "PUT /commerce/memberships/:id/action",
    impl: (c) => (i) =>
      wire(
        c.enc.commerce.payerUpdateMembership(i.membershipId, {
          idempotencyKey: i.idempotencyKey,
          action: i.action,
        }),
      ),
  },
  freezeMembership: {
    service: "commerce",
    endpoint: "PUT /commerce/memberships/:id/freeze",
    impl: (c) => (i) =>
      wire(
        c.enc.commerce.freezeMembership(i.membershipId, {
          idempotencyKey: i.idempotencyKey,
          from: i.from,
          until: i.until,
          reason: i.reason,
        }),
      ),
  },

  // --- family: wallet & saved cards (Stripe SetupIntent) ------------------------------------------
  membershipRecommendation: {
    service: "commerce",
    endpoint: "GET /commerce/memberships/:id/recommendation",
    impl: (c) => (id) => wire(c.enc.commerce.membershipRecommendation(id)),
  },
  creditForecast: {
    service: "commerce",
    endpoint: "GET /commerce/admin/credit-forecast",
    impl: (c) => () => wire(c.enc.commerce.creditForecast()),
  },
  // Spec 058: session bookings (funded by the family's sessions when the academy says so),
  // waitlists, desk pauses and the session reports.
  sessionBookings: {
    service: "commerce",
    endpoint: "GET /events/:id/bookings",
    impl: (c) => (eventId) => wire(c.enc.scheduling.sessionBookings(eventId)),
  },
  sessionBookingQuote: {
    service: "commerce",
    endpoint: "GET /events/:id/bookings/quote",
    impl:
      (c) =>
      ({ eventId, ...q }) =>
        wire(c.enc.scheduling.sessionBookingQuote(eventId, q)),
  },
  bookSession: {
    service: "commerce",
    endpoint: "POST /events/:id/bookings",
    impl:
      (c) =>
      ({ eventId, ...i }) =>
        wire(c.enc.scheduling.bookSession(eventId, i)),
  },
  cancelSessionBooking: {
    service: "commerce",
    endpoint: "PUT /session-bookings/:id/cancel",
    impl:
      (c) =>
      ({ bookingId, ...i }) =>
        wire(c.enc.scheduling.cancelSessionBooking(bookingId, i)),
  },
  sessionWaitlist: {
    service: "commerce",
    endpoint: "GET /events/:id/waitlist",
    impl: (c) => (eventId) => wire(c.enc.scheduling.sessionWaitlist(eventId)),
  },
  joinSessionWaitlist: {
    service: "commerce",
    endpoint: "POST /events/:id/waitlist",
    impl:
      (c) =>
      ({ eventId, ...i }) =>
        wire(c.enc.scheduling.joinSessionWaitlist(eventId, i)),
  },
  leaveSessionWaitlist: {
    service: "commerce",
    endpoint: "PUT /session-waitlist/:id/leave",
    impl:
      (c) =>
      ({ entryId, ...i }) =>
        wire(c.enc.scheduling.leaveSessionWaitlist(entryId, i)),
  },
  adminPauseMembership: {
    service: "commerce",
    endpoint: "PUT /commerce/admin/memberships/:id/pause",
    impl:
      (c) =>
      ({ membershipId, ...i }) =>
        wire(c.enc.commerce.adminPauseMembership(membershipId, i)),
  },
  membershipPauseSuggestion: {
    service: "commerce",
    endpoint: "GET /commerce/admin/memberships/:id/pause-suggestion",
    impl: (c) => (id) => wire(c.enc.commerce.membershipPauseSuggestion(id)),
  },
  sessionReport: {
    service: "commerce",
    endpoint: "GET /commerce/admin/reports/sessions",
    impl: (c) => (q) => wire(c.enc.commerce.sessionReport(q)),
  },
  sessionReportCsv: {
    service: "commerce",
    endpoint: "GET /commerce/admin/reports/sessions/csv",
    impl: (c) => (q) => wire(c.enc.commerce.sessionReportCsvExport(q)),
  },
  fxRates: {
    service: "commerce",
    endpoint: "GET /commerce/admin/fx/rates",
    impl: (c) => () => wire(c.enc.commerce.fxRates()),
  },
  setFxRate: {
    service: "commerce",
    endpoint: "POST /commerce/admin/fx/rates",
    impl: (c) => (i) => wire(c.enc.commerce.setFxRate(i)),
  },
  wallet: {
    service: "commerce",
    endpoint: "GET /commerce/wallet",
    impl: (c) => () => wire(c.enc.commerce.wallet({})),
  },
  myEntitlements: {
    service: "commerce",
    endpoint: "GET /commerce/entitlements",
    impl: (c) => async () => wire((await c.enc.commerce.myEntitlements()).children),
  },
  savedPaymentMethods: {
    service: "commerce",
    endpoint: "GET /commerce/payment-methods",
    impl: (c) => async () => wire((await c.enc.commerce.savedPaymentMethods()).methods),
  },
  createCardSetup: {
    service: "commerce",
    endpoint: "POST /commerce/card-setup",
    impl: (c) => (i) => wire(c.enc.commerce.createCardSetup({ idempotencyKey: i.idempotencyKey })),
  },
  addPaymentMethod: {
    service: "commerce",
    endpoint: "POST /commerce/payment-methods",
    impl: (c) => (i) => wire(c.enc.commerce.addPaymentMethod({ ...w(i), provider: "stripe" })),
  },
  setDefaultPaymentMethod: {
    service: "commerce",
    endpoint: "PUT /commerce/payment-methods/:id/default",
    impl: (c) => async (i) =>
      wire(
        (
          await c.enc.commerce.setDefaultPaymentMethod(i.paymentMethodId, {
            idempotencyKey: i.idempotencyKey,
          })
        ).methods,
      ),
  },
  setAutopay: {
    service: "commerce",
    endpoint: "PUT /commerce/payment-methods/:id/autopay",
    impl: (c) => async (i) =>
      wire(
        (
          await c.enc.commerce.setAutopay(i.paymentMethodId, {
            idempotencyKey: i.idempotencyKey,
            enabled: i.enabled,
          })
        ).methods,
      ),
  },
  removePaymentMethod: {
    service: "commerce",
    endpoint: "PUT /commerce/payment-methods/:id/remove",
    impl: (c) => async (i) =>
      wire(
        (
          await c.enc.commerce.removePaymentMethod(i.paymentMethodId, {
            idempotencyKey: i.idempotencyKey,
          })
        ).methods,
      ),
  },

  // --- family: orders, refunds, returns -----------------------------------------------------------
  myOrders: {
    service: "commerce",
    endpoint: "GET /commerce/orders",
    impl: (c) => async (q) => wire((await c.enc.commerce.myOrders({ status: q?.status })).orders),
  },
  order: {
    service: "commerce",
    endpoint: "GET /commerce/orders/:id",
    impl: (c) => (id) => wire(c.enc.commerce.order(id)),
  },
  requestRefund: {
    service: "commerce",
    endpoint: "POST /commerce/refunds/request",
    impl: (c) => (i) => wire(c.enc.commerce.requestRefund(w(i))),
  },
  requestReturn: {
    service: "commerce",
    endpoint: "POST /commerce/returns",
    impl: (c) => (i) => wire(c.enc.commerce.requestReturn(w(i))),
  },

  // --- console: Finance › Invoices ----------------------------------------------------------------
  adminInvoices: {
    service: "commerce",
    endpoint: "GET /commerce/admin/invoices",
    impl: (c) => async (q) =>
      wire(
        (await c.enc.commerce.adminInvoices({ status: q?.status, payerUserId: q?.payerUserId }))
          .invoices,
      ),
  },
  adminInvoice: {
    service: "commerce",
    endpoint: "GET /commerce/admin/invoices/:id",
    impl: (c) => async (id) => wire(await c.enc.commerce.adminInvoice(id)),
  },
  issueInvoice: {
    service: "commerce",
    endpoint: "POST /commerce/admin/invoices",
    impl: (c) => (i) => wire(c.enc.commerce.issueOneOffInvoice(w(i))),
  },
  importOpeningBalances: {
    service: "commerce",
    endpoint: "POST /commerce/admin/opening-balances/import",
    impl: (c) => (i) => wire(c.enc.commerce.importOpeningBalances(w(i))),
  },
  voidInvoices: {
    service: "commerce",
    endpoint: "POST /commerce/admin/invoices/void",
    impl: (c) => (i) =>
      wire(
        c.enc.commerce.voidInvoices({
          idempotencyKey: i.idempotencyKey,
          invoiceIds: [...i.invoiceIds],
          reason: i.reason,
        }),
      ),
  },
  remindInvoices: {
    service: "commerce",
    endpoint: "POST /commerce/admin/invoices/remind",
    impl: (c) => (i) =>
      wire(
        c.enc.commerce.remindInvoices({
          idempotencyKey: i.idempotencyKey,
          invoiceIds: [...i.invoiceIds],
        }),
      ),
  },
  recordInvoicePayment: {
    service: "commerce",
    endpoint: "POST /commerce/admin/invoices/:id/payments",
    impl: (c) => (i) =>
      wire(
        c.enc.commerce.recordInvoicePayment(i.invoiceId, {
          idempotencyKey: i.idempotencyKey,
          method: i.method,
          amountMinor: i.amountMinor,
          reference: i.reference,
        }),
      ),
  },

  // --- console: Finance › Memberships -------------------------------------------------------------
  adminMemberships: {
    service: "commerce",
    endpoint: "GET /commerce/admin/memberships",
    impl: (c) => (q) => wire(c.enc.commerce.adminMemberships({ status: q?.status })),
  },
  adminUpdateMembership: {
    service: "commerce",
    endpoint: "PUT /commerce/admin/memberships/:id",
    impl: (c) => (i) => {
      const ch = i.change;
      return wire(
        c.enc.commerce.adminUpdateMembership(i.membershipId, {
          idempotencyKey: i.idempotencyKey,
          kind: ch.kind,
          reason: "reason" in ch ? ch.reason : null,
          atPeriodEnd: ch.kind === "cancel" ? ch.atPeriodEnd : null,
          planId: ch.kind === "change_plan" ? ch.planId : null,
        }),
      );
    },
  },

  // --- console: orders ----------------------------------------------------------------------------
  adminOrders: {
    service: "commerce",
    endpoint: "GET /commerce/admin/orders",
    impl: (c) => async (q) =>
      wire(
        (
          await c.enc.commerce.adminOrders({
            status: q?.status,
            kind: q?.kind,
            payerUserId: q?.payerUserId,
            limit: 100,
          })
        ).orders,
      ),
  },
  adminPayers: {
    service: "commerce",
    endpoint: "GET /commerce/admin/payers",
    impl: (c) => async (q) =>
      wire(
        (
          await c.enc.commerce.adminPayers({
            q: q?.q,
            limit: q?.limit,
            ids: q?.ids?.length ? q.ids.join(",") : undefined,
          })
        ).payers,
      ),
  },
  adminProducts: {
    service: "commerce",
    endpoint: "GET /commerce/admin/products",
    impl: (c) => async () => wire((await c.enc.commerce.adminProducts()).products),
  },
  createMembershipPlan: {
    service: "commerce",
    endpoint: "POST /commerce/admin/plans",
    impl: (c) => (i) => wire(c.enc.commerce.upsertPlan(w(i) as never)),
  },
  createSessionPack: {
    service: "commerce",
    endpoint: "POST /commerce/admin/products",
    impl: (c) => (i) =>
      wire(
        c.enc.commerce.upsertProduct({
          ...w(i),
          kind: "session_pack",
          returnWindowDays: null,
          variants: [],
        } as never),
      ),
  },
  quoteOrder: {
    service: "commerce",
    endpoint: "POST /commerce/admin/orders/quote",
    impl: (c) => (d) => wire(c.enc.commerce.quoteOrder(w(d) as never)),
  },
  createOrder: {
    service: "commerce",
    endpoint: "POST /commerce/admin/orders",
    impl: (c) => (i) => wire(c.enc.commerce.createOrderEndpoint(w(i) as never)),
  },
  transitionOrders: {
    service: "commerce",
    endpoint: "POST /commerce/admin/orders/transition",
    impl: (c) => (i) => wire(c.enc.commerce.transitionOrders(w(i))),
  },
  // Desk payments go through the caller's open till (X.71): refused without one; the till keeps
  // the receipt. The order is read back so "Take payment" keeps its OrderView contract.
  recordDeskPayment: {
    service: "frontdesk",
    endpoint: "POST /front-desk/till/orders/:orderId/payment",
    impl: (c) => async (i) => {
      const movement = await c.enc.frontdesk.takeTillPayment(i.orderId, {
        idempotencyKey: i.idempotencyKey,
        method: i.method,
        reference: i.reference,
      });
      const order = await wire<OrderView>(c.enc.commerce.adminOrder(i.orderId));
      // The till's own figure for this payment (cash rounding included) rides back on the order, so
      // the desk receipt shows what the till recorded (MV6).
      return { ...order, deskTaken: movement.amount };
    },
  },
  deskSavedCards: {
    service: "commerce",
    endpoint: "GET /commerce/admin/orders/:id/saved-cards",
    impl: (c) => (orderId) => wire(c.enc.commerce.deskSavedCards(orderId)),
  },
  chargeDeskCardOnFile: {
    service: "commerce",
    endpoint: "POST /commerce/admin/orders/:id/card-on-file",
    impl: (c) => (i) =>
      wire(
        c.enc.commerce.chargeDeskCardOnFile(i.orderId, {
          idempotencyKey: i.idempotencyKey,
          paymentMethodId: i.paymentMethodId,
          payerConsented: i.payerConsented,
        }),
      ),
  },
  terminalStatus: {
    service: "commerce",
    endpoint: "GET /commerce/admin/terminal",
    impl: (c) => () => wire(c.enc.commerce.terminalStatus()),
  },
  setTerminalLocation: {
    service: "commerce",
    endpoint: "PUT /commerce/admin/terminal/location",
    impl: (c) => (i) =>
      wire(
        c.enc.commerce.setTerminalLocation({
          idempotencyKey: i.idempotencyKey,
          displayName: i.displayName,
          address: i.address,
        }),
      ),
  },
  terminalConnectionToken: {
    service: "commerce",
    endpoint: "POST /commerce/terminal/connection-token",
    impl: (c) => (i) =>
      c.enc.commerce.terminalConnectionToken({ idempotencyKey: i.idempotencyKey }),
  },
  startTerminalPayment: {
    service: "commerce",
    endpoint: "POST /commerce/admin/orders/:id/terminal-payment",
    impl: (c) => (i) =>
      c.enc.commerce.startTerminalPayment(i.orderId, { idempotencyKey: i.idempotencyKey }),
  },
  createInvoicePaymentLink: {
    service: "commerce",
    endpoint: "POST /commerce/admin/invoices/:id/payment-link",
    impl: (c) => (i) =>
      c.enc.commerce.createInvoicePaymentLink(i.invoiceId, { idempotencyKey: i.idempotencyKey }),
  },

  createMyInvoicePayLink: {
    service: "commerce",
    endpoint: "POST /commerce/invoices/:id/pay-link",
    impl: (c) => (i) =>
      c.enc.commerce.createMyInvoicePayLink(i.invoiceId, { idempotencyKey: i.idempotencyKey }),
  },

  // --- console: refunds & returns -----------------------------------------------------------------
  adminRefunds: {
    service: "commerce",
    endpoint: "GET /commerce/admin/refunds",
    impl: (c) => async (q) =>
      wire((await c.enc.commerce.adminRefunds({ status: q?.status })).refunds),
  },
  issueRefund: {
    service: "commerce",
    endpoint: "POST /commerce/admin/refunds",
    impl: (c) => (i) => wire(c.enc.commerce.issueRefund(w(i))),
  },
  markRefundPaidOut: {
    service: "commerce",
    endpoint: "POST /commerce/admin/refunds/:id/paid-out",
    impl: (c) => (i) =>
      wire(
        c.enc.commerce.markRefundPaidOutEndpoint(i.refundId, {
          idempotencyKey: i.idempotencyKey,
          reference: i.reference,
        }),
      ),
  },
  decideRefunds: {
    service: "commerce",
    endpoint: "POST /commerce/admin/refunds/decide",
    impl: (c) => (i) => wire(c.enc.commerce.decideRefunds(w(i))),
  },
  adminReturns: {
    service: "commerce",
    endpoint: "GET /commerce/admin/returns",
    impl: (c) => async (q) =>
      wire((await c.enc.commerce.adminReturns({ status: q?.status })).returns),
  },
  advanceReturns: {
    service: "commerce",
    endpoint: "POST /commerce/admin/returns/advance",
    impl: (c) => (i) => wire(c.enc.commerce.advanceReturns(w(i))),
  },

  // --- console: wallets, ledger, discounts --------------------------------------------------------
  adminWallet: {
    service: "commerce",
    endpoint: "GET /commerce/admin/wallets/:payerUserId",
    impl: (c) => (i) => wire(c.enc.commerce.adminWallet(i, {})),
  },
  adjustWallet: {
    service: "commerce",
    endpoint: "POST /commerce/admin/wallets/adjust",
    impl: (c) => (i) => wire(c.enc.commerce.adjustWallet(w(i) as never)),
  },
  adminLedgerSummary: {
    service: "commerce",
    endpoint: "GET /commerce/admin/ledger/summary",
    impl: (c) => async () => {
      const r = await c.enc.commerce.adminLedgerSummary();
      const one = r.summaries.find((x) => x.currency === r.currency) ?? r.summaries[0];
      return wire(
        one ?? {
          currency: r.currency,
          accounts: [],
          net: { amountMinor: 0, currency: r.currency },
          transactions: 0,
        },
      );
    },
  },
  adminWallets: {
    service: "commerce",
    endpoint: "GET /commerce/admin/wallets",
    impl: (c) => async () => wire((await c.enc.commerce.adminWallets()).wallets),
  },
  adminWalletActivity: {
    service: "commerce",
    endpoint: "GET /commerce/admin/wallet-activity",
    impl: (c) => async (q) =>
      wire((await c.enc.commerce.adminWalletActivity({ payerUserId: q?.payerUserId })).activity),
  },
  adminDiscounts: {
    service: "commerce",
    endpoint: "GET /commerce/admin/discounts",
    impl: (c) => async () => wire((await c.enc.commerce.adminDiscounts()).discounts),
  },
  upsertDiscount: {
    service: "commerce",
    endpoint: "POST /commerce/admin/discounts",
    impl: (c) => (i) => wire(c.enc.commerce.upsertDiscount(w(i))),
  },
  upsertPlan: {
    service: "commerce",
    endpoint: "POST /commerce/admin/plans",
    // The contract carries a Money price; the endpoint takes flat priceMinor + currency.
    impl: (c) => (i) => {
      const { price, ...rest } = i;
      return wire(
        c.enc.commerce.upsertPlan(
          w({ ...rest, priceMinor: price.amountMinor, currency: price.currency }),
        ),
      );
    },
  },
  setDiscountsActive: {
    service: "commerce",
    endpoint: "PUT /commerce/admin/discounts/active",
    impl: (c) => (i) => wire(c.enc.commerce.setDiscountsActive(w(i))),
  },

  // --- console: Stripe Connect onboarding (skeleton) ---------------------------------------------
  connectStatus: {
    service: "commerce",
    endpoint: "GET /commerce/admin/connect",
    impl: (c) => () => wire(c.enc.commerce.connectStatus()),
  },
  startConnectOnboarding: {
    service: "commerce",
    endpoint: "POST /commerce/admin/connect/onboarding",
    impl: (c) => (i) => wire(c.enc.commerce.startConnectOnboarding(w(i))),
  },
  startConnectOAuth: {
    service: "commerce",
    endpoint: "POST /commerce/admin/connect/oauth-link",
    impl: (c) => (i) => wire(c.enc.commerce.startConnectOAuth(w(i))),
  },
  completeConnectOAuth: {
    service: "commerce",
    endpoint: "POST /commerce/admin/connect/oauth-complete",
    impl: (c) => (i) => wire(c.enc.commerce.completeConnectOAuth(w(i))),
  },
  connectPayouts: {
    service: "commerce",
    endpoint: "GET /commerce/admin/connect/payouts",
    impl: (c) => () => wire(c.enc.commerce.connectPayouts()),
  },
  connectPayoutsCsv: {
    service: "commerce",
    endpoint: "GET /commerce/admin/connect/payouts/csv",
    impl: (c) => () => wire(c.enc.commerce.connectPayoutsCsv()),
  },
  connectBalance: {
    service: "commerce",
    endpoint: "GET /commerce/admin/connect/balance",
    impl: (c) => () => wire(c.enc.commerce.connectBalance()),
  },

  // --- disputes, resolution cases, payment plans, ZATCA preview (hidden in the pilot, on with commerce) --
  adminDisputes: {
    service: "commerce",
    endpoint: "GET /commerce/admin/disputes",
    impl: (c) => async () => wire((await c.enc.commerce.adminDisputes()).disputes),
  },
  adminCases: {
    service: "commerce",
    endpoint: "GET /commerce/admin/cases",
    impl: (c) => async (q) =>
      wire(
        (await c.enc.commerce.adminCases({ status: q?.status, assigneeUserId: q?.assigneeUserId }))
          .cases,
      ),
  },
  myCases: {
    service: "commerce",
    endpoint: "GET /commerce/cases",
    impl: (c) => async () => wire((await c.enc.commerce.myCases()).cases),
  },
  adminPaymentPlans: {
    service: "commerce",
    endpoint: "GET /commerce/admin/payment-plans",
    impl: (c) => async () => wire((await c.enc.commerce.adminPaymentPlans()).plans),
  },
  acceptDisputes: {
    service: "commerce",
    endpoint: "POST /commerce/admin/disputes/accept",
    impl: (c) => (i) => wire(c.enc.commerce.acceptDisputes(w(i))),
  },
  addDisputeEvidence: {
    service: "commerce",
    endpoint: "POST /commerce/admin/disputes/:id/evidence",
    impl: (c) => (i) => wire(c.enc.commerce.addDisputeEvidence(i.disputeId, w(i))),
  },
  submitDisputeEvidence: {
    service: "commerce",
    endpoint: "POST /commerce/admin/disputes/:id/submit",
    impl: (c) => (i) => wire(c.enc.commerce.submitDisputeEvidence(i.disputeId, w(i))),
  },
  createCase: {
    service: "commerce",
    endpoint: "POST /commerce/admin/cases",
    impl: (c) => (i) => wire(c.enc.commerce.createCase(w(i))),
  },
  updateCase: {
    service: "commerce",
    endpoint: "PATCH /commerce/admin/cases/:id",
    impl: (c) => (i) => wire(c.enc.commerce.updateCase(i.caseId, w(i))),
  },
  openCase: {
    service: "commerce",
    endpoint: "POST /commerce/cases",
    impl: (c) => (i) => wire(c.enc.commerce.openCase(w(i))),
  },
  replyToCase: {
    service: "commerce",
    endpoint: "POST /commerce/cases/:id/reply",
    impl: (c) => (i) => wire(c.enc.commerce.replyToCase(i.caseId, w(i))),
  },
  createPaymentPlan: {
    service: "commerce",
    endpoint: "POST /commerce/admin/payment-plans",
    impl: (c) => (i) => wire(c.enc.commerce.createPaymentPlan(w(i))),
  },
  cancelPaymentPlans: {
    service: "commerce",
    endpoint: "POST /commerce/admin/payment-plans/cancel",
    impl: (c) => (i) => wire(c.enc.commerce.cancelPaymentPlans(w(i))),
  },
  zatcaPreview: {
    service: "commerce",
    endpoint: "GET /commerce/admin/zatca/preview",
    impl: (c) => (i) => wire(c.enc.commerce.zatcaPreview(w(i))),
  },
  invoicePdf: {
    service: "commerce",
    endpoint: "GET /commerce/invoices/:id/pdf",
    impl: (c) => (i) => wire(c.enc.commerce.invoicePdf(i.invoiceId, { lang: i.lang })),
  },
  creditNotePdf: {
    service: "commerce",
    endpoint: "GET /commerce/credit-notes/:id/pdf",
    impl: (c) => (i) => wire(c.enc.commerce.creditNotePdf(i.creditNoteId, { lang: i.lang })),
  },

  // --- console: money follow-ups (VAT status, alerts, reversals, balance credit, tax export) -----
  vatStatus: {
    service: "commerce",
    endpoint: "GET /commerce/admin/vat-status",
    impl: (c) => () => wire(c.enc.commerce.vatStatus()),
  },
  financeAlerts: {
    service: "commerce",
    endpoint: "GET /commerce/admin/finance-alerts",
    impl: (c) => async () => wire((await c.enc.commerce.financeAlerts()).alerts),
  },
  resolveFinanceAlert: {
    service: "commerce",
    endpoint: "POST /commerce/admin/finance-alerts/:id/resolve",
    impl: (c) => (i) =>
      wire(
        c.enc.commerce.resolveFinanceAlert(i.alertId, {
          idempotencyKey: i.idempotencyKey,
          resolution: i.resolution,
        }),
      ),
  },
  invoicePayments: {
    service: "commerce",
    endpoint: "GET /commerce/admin/invoices/:id/payments",
    impl: (c) => async (id) => wire((await c.enc.commerce.invoicePaymentsList(id)).payments),
  },
  reverseInvoicePayment: {
    service: "commerce",
    endpoint: "POST /commerce/admin/invoices/:id/payments/:paymentId/reverse",
    impl: (c) => (i) =>
      wire(
        c.enc.commerce.reverseInvoicePayment(i.invoiceId, i.paymentId, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
        }),
      ),
  },
  // --- schools that pay (ACA-783) ---------------------------------------------------------------
  adminBillingAccounts: {
    service: "commerce",
    endpoint: "GET /commerce/admin/billing-accounts",
    impl: (c) => async () => wire((await c.enc.commerce.adminBillingAccounts()).accounts),
  },
  saveBillingAccount: {
    service: "commerce",
    endpoint: "POST /commerce/admin/billing-accounts",
    impl: (c) => (i) =>
      wire(
        c.enc.commerce.saveBillingAccount({
          idempotencyKey: i.idempotencyKey,
          id: i.id,
          legalName: i.legalName,
          taxNumber: i.taxNumber,
          contactName: i.contactName,
          contactEmail: i.contactEmail,
          termsDays: i.termsDays,
          currency: i.currency,
          status: i.status,
          address: i.address,
          version: i.version,
        }),
      ),
  },
  billingAccountAthletes: {
    service: "commerce",
    endpoint: "GET /commerce/admin/billing-accounts/:id/athletes",
    impl: (c) => async (accountId) =>
      wire((await c.enc.commerce.billingAccountAthletes(accountId)).athletes),
  },
  attachBillingAccountAthlete: {
    service: "commerce",
    endpoint: "POST /commerce/admin/billing-accounts/:id/athletes",
    impl: (c) => (i) =>
      wire(
        c.enc.commerce.attachBillingAccountAthlete(i.accountId, {
          idempotencyKey: i.idempotencyKey,
          athleteId: i.athleteId,
          splitKind: i.splitKind,
          splitValue: i.splitValue,
          validFrom: i.validFrom,
          validTo: i.validTo,
        }),
      ),
  },
  detachBillingAccountAthlete: {
    service: "commerce",
    endpoint: "POST /commerce/admin/billing-accounts/:id/athletes/:athleteId/detach",
    impl: (c) => (i) =>
      wire(
        c.enc.commerce.detachBillingAccountAthlete(i.accountId, i.athleteId, {
          idempotencyKey: i.idempotencyKey,
          validFrom: i.validFrom,
        }),
      ),
  },
  adminPurchaseOrders: {
    service: "commerce",
    endpoint: "GET /commerce/admin/billing-accounts/:id/purchase-orders",
    impl: (c) => async (accountId) =>
      wire((await c.enc.commerce.adminPurchaseOrders(accountId)).purchaseOrders),
  },
  savePurchaseOrder: {
    service: "commerce",
    endpoint: "POST /commerce/admin/billing-accounts/:id/purchase-orders",
    impl: (c) => (i) =>
      wire(
        c.enc.commerce.savePurchaseOrder(i.accountId, {
          idempotencyKey: i.idempotencyKey,
          purchaseOrderId: i.purchaseOrderId,
          number: i.number,
          capMinor: i.capMinor,
          validFrom: i.validFrom,
          validTo: i.validTo,
          status: i.status,
          version: i.version,
        }),
      ),
  },
  schoolInvoices: {
    service: "commerce",
    endpoint: "GET /commerce/admin/billing-accounts/:id/invoices",
    impl: (c) => async (accountId) => wire(await c.enc.commerce.schoolInvoices(accountId)),
  },
  issueSchoolInvoice: {
    service: "commerce",
    endpoint: "POST /commerce/admin/billing-accounts/:id/invoices",
    impl: (c) => (i) =>
      wire(
        c.enc.commerce.issueSchoolInvoice(i.accountId, {
          idempotencyKey: i.idempotencyKey,
          scopeId: i.scopeId,
          lines: i.lines.map((l) => ({
            description: l.description,
            quantity: l.quantity,
            unitMinor: l.unitMinor,
          })),
          purchaseOrderId: i.purchaseOrderId,
          notes: i.notes,
        }),
      ),
  },
  quoteSchoolSplit: {
    service: "commerce",
    endpoint: "POST /commerce/admin/school-split/quote",
    impl: (c) => (i) =>
      wire(
        c.enc.commerce.quoteSchoolSplit({
          description: i.description,
          amountMinor: i.amountMinor,
          currency: i.currency,
          athletes: i.athletes.map((x) => ({ athleteId: x.athleteId, payerUserId: x.payerUserId })),
          onDay: i.onDay,
        }),
      ),
  },
  issueSchoolSplitCharge: {
    service: "commerce",
    endpoint: "POST /commerce/admin/school-split",
    impl: (c) => (i) =>
      wire(
        c.enc.commerce.issueSchoolSplitCharge({
          idempotencyKey: i.idempotencyKey,
          description: i.description,
          amountMinor: i.amountMinor,
          currency: i.currency,
          athletes: i.athletes.map((x) => ({ athleteId: x.athleteId, payerUserId: x.payerUserId })),
          onDay: i.onDay,
          scopeId: i.scopeId,
          familyDueOn: i.familyDueOn,
          purchaseOrders: i.purchaseOrders?.map((p) => ({
            accountId: p.accountId,
            purchaseOrderId: p.purchaseOrderId,
          })),
        }),
      ),
  },
  creditInvoiceBalance: {
    service: "commerce",
    endpoint: "POST /commerce/admin/invoices/:id/credit-balance",
    impl: (c) => (i) =>
      wire(
        c.enc.commerce.creditInvoiceBalanceEndpoint(i.invoiceId, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
        }),
      ),
  },
  exportTaxDocuments: {
    service: "commerce",
    endpoint: "POST /commerce/admin/exports/tax-documents",
    impl: (c) => (i) =>
      wire(
        c.enc.commerce.exportTaxDocuments({
          idempotencyKey: i.idempotencyKey,
          from: i.from,
          to: i.to,
        }),
      ),
  },
};
