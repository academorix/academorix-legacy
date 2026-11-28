import type {
  CaseId,
  CaseStatus,
  Id,
  OrderId,
  OrderKind,
  OrderStatus,
  Refund,
  ReturnStatus,
} from "@academorix/domain";
import { skipToken, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { AcademorixClient } from "../client";
import type { OrderDraft, SchoolSplitInput } from "../commerce";
import { newIdempotencyKey } from "../idempotency";
import { useApi } from "./api-context";
import { refreshReportsAfterMoney } from "./reports-refresh";

/*
 * Commerce hooks. Every key sits under "commerce" (family + console reads); a commerce
 * write refreshes every "commerce" read plus the billing reads it touches (invoices,
 * the family overview, console invoice lists), so a split payment updates the wallet,
 * the order timeline and the invoice at once.
 */

export const commerceKeys = {
  wallet: ["commerce", "wallet"] as const,
  entitlements: ["commerce", "entitlements"] as const,
  /** Under `entitlements`, so a unit write refreshes the forecast too. */
  creditForecast: ["commerce", "entitlements", "forecast"] as const,
  fxRates: ["commerce", "admin", "fxRates"] as const,
  // Spec 058: session bookings / waitlists (under "commerce": a money write refreshes them).
  sessionBookings: (eventId: string) => ["commerce", "sessionBookings", eventId] as const,
  sessionBookingQuote: (q: object) => ["commerce", "sessionBookings", "quote", q] as const,
  sessionWaitlist: (eventId: string) => ["commerce", "sessionWaitlist", eventId] as const,
  pauseSuggestion: (membershipId: string) =>
    ["commerce", "admin", "pauseSuggestion", membershipId] as const,
  sessionReport: (q: object) => ["commerce", "admin", "sessionReport", q] as const,
  methods: ["commerce", "methods"] as const,
  orders: (status?: OrderStatus) => ["commerce", "orders", status ?? "all"] as const,
  order: (id: string) => ["commerce", "order", id] as const,
  quote: (q: { invoiceId?: string; orderId?: string }) => ["commerce", "quote", q] as const,
  cases: ["commerce", "cases"] as const,
  case: (id: string) => ["commerce", "case", id] as const,
  // console
  adminOrders: (q?: object) => ["commerce", "admin", "orders", q ?? {}] as const,
  products: ["commerce", "admin", "products"] as const,
  payers: (q?: object) => ["commerce", "admin", "payers", q ?? {}] as const,
  orderQuote: (d: OrderDraft) => ["commerce", "admin", "orderQuote", d] as const,
  refunds: (status?: string) => ["commerce", "admin", "refunds", status ?? "all"] as const,
  returns: (status?: string) => ["commerce", "admin", "returns", status ?? "all"] as const,
  disputes: ["commerce", "admin", "disputes"] as const,
  adminCases: (q?: object) => ["commerce", "admin", "cases", q ?? {}] as const,
  assignees: ["commerce", "admin", "assignees"] as const,
  wallets: ["commerce", "admin", "wallets"] as const,
  walletActivity: (payerUserId?: string) =>
    ["commerce", "admin", "walletActivity", payerUserId ?? "all"] as const,
  adminWallet: (payerUserId: string) => ["commerce", "admin", "wallet", payerUserId] as const,
  ledger: ["commerce", "admin", "ledger"] as const,
  discounts: ["commerce", "admin", "discounts"] as const,
  plans: ["commerce", "admin", "plans"] as const,
  dunning: ["commerce", "admin", "dunning"] as const,
  settings: ["commerce", "admin", "settings"] as const,
  recommendation: (membershipId: string) => ["commerce", "recommendation", membershipId] as const,
  invoicing: ["commerce", "admin", "invoicing"] as const,
  sessionFill: ["commerce", "admin", "session-fill"] as const,
  zatca: (q: { invoiceId?: string; orderId?: string }) =>
    ["commerce", "admin", "zatca", q] as const,
  // Spec 058 Phase 1c (row 15.18): packs, extras, price book, entitlements, exceptions.
  packs: ["commerce", "packs"] as const,
  myExtras: ["commerce", "extras", "mine"] as const,
  extraAuthorizations: (athleteId: string) =>
    ["commerce", "extras", "authorizations", athleteId] as const,
  pricingOffers: ["commerce", "admin", "pricing", "offers"] as const,
  priceVersions: (offerId: string) =>
    ["commerce", "admin", "pricing", "versions", offerId] as const,
  creditRules: ["commerce", "admin", "pricing", "creditRules"] as const,
  bookingPolicyVersions: ["commerce", "admin", "pricing", "policies"] as const,
  entitlementPlayers: (q: object) => ["commerce", "admin", "entitlements", "players", q] as const,
  playerEntitlements: (athleteId: string) =>
    ["commerce", "admin", "entitlements", "player", athleteId] as const,
  deferredRevenue: ["commerce", "admin", "entitlements", "deferred"] as const,
  staffExtras: (q: object) => ["commerce", "admin", "extras", q] as const,
  entitlementExceptions: (q: object) => ["commerce", "admin", "exceptions", q] as const,
  vatStatus: ["commerce", "admin", "vat-status"] as const,
  financeAlerts: ["commerce", "admin", "finance-alerts"] as const,
  /** The order payer's saved cards for "Card on file" at the desk (ACA-2442). */
  deskSavedCards: (orderId: string) => ["commerce", "admin", "deskSavedCards", orderId] as const,
  invoicePayments: (invoiceId: string) =>
    ["commerce", "admin", "invoice-payments", invoiceId] as const,
  // Schools that pay (ACA-783): under "commerce", so every money write refreshes them.
  schools: ["commerce", "admin", "schools"] as const,
  schoolAthletes: (accountId: string) =>
    ["commerce", "admin", "schools", accountId, "athletes"] as const,
  schoolPurchaseOrders: (accountId: string) =>
    ["commerce", "admin", "schools", accountId, "purchase-orders"] as const,
  schoolInvoices: (accountId: string) =>
    ["commerce", "admin", "schools", accountId, "invoices"] as const,
  schoolSplitQuote: (q: SchoolSplitInput | null) =>
    ["commerce", "admin", "schools", "split-quote", q ?? {}] as const,
};

type Arg<K extends keyof AcademorixClient> = AcademorixClient[K] extends (
  a: infer A,
  ...r: never[]
) => unknown
  ? A
  : never;
type WithoutKey<T> = Omit<T, "idempotencyKey"> & { idempotencyKey?: string };
type Result<K extends keyof AcademorixClient> = Awaited<
  ReturnType<Extract<AcademorixClient[K], (...a: never[]) => unknown>>
>;

/** Billing roots every money write can change. */
const MONEY_ROOTS = [
  "commerce",
  "invoices",
  "invoice",
  "family",
  "admin",
  "notifications",
  "finance",
  // A desk payment lands on the cashier's till (X.71).
  "frontDesk",
  // The dashboards' "collected" and the KPI tiles are reports reads (ACA-1917): see reports-refresh.ts.
  "reports",
] as const;

/** A commerce write: adds an idempotency key (reuse it when retrying), refreshes money reads. */
function useCommerceWrite<K extends keyof AcademorixClient>(
  method: K,
  /**
   * `gcTime: 0` for a write whose answer is a bearer secret (a pay link): never kept once unused.
   * `networkMode: "always"` for a write a person waits on at a desk: tried at once and failing out
   * loud, never paused by a connection guess and fired later after they left.
   */
  opts: { gcTime?: number; networkMode?: "always" } = {},
) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    ...(opts.gcTime !== undefined ? { gcTime: opts.gcTime } : {}),
    ...(opts.networkMode ? { networkMode: opts.networkMode } : {}),
    mutationFn: (input: WithoutKey<Arg<K>>) => {
      const full = {
        ...input,
        idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
      } as Arg<K>;
      return (api[method] as (a: Arg<K>) => Promise<Result<K>>)(full);
    },
    onSettled: () => {
      // The reports projection catches up a moment after the write: look again (reports-refresh.ts).
      refreshReportsAfterMoney(qc);
      return Promise.all(MONEY_ROOTS.map((r) => qc.invalidateQueries({ queryKey: [r] })));
    },
  });
}

// --- family reads -------------------------------------------------------------------------------
export const useWallet = () => {
  const api = useApi();
  return useQuery({ queryKey: commerceKeys.wallet, queryFn: () => api.wallet() });
};
/** Spec 058 E.23: each child's session units (allowance, lots, reservations, history). */
export const useMyEntitlements = () => {
  const api = useApi();
  return useQuery({ queryKey: commerceKeys.entitlements, queryFn: () => api.myEntitlements() });
};
export const useSavedPaymentMethods = () => {
  const api = useApi();
  return useQuery({ queryKey: commerceKeys.methods, queryFn: () => api.savedPaymentMethods() });
};
export const useMyOrders = (status?: OrderStatus) => {
  const api = useApi();
  return useQuery({
    queryKey: commerceKeys.orders(status),
    queryFn: () => api.myOrders(status ? { status } : undefined),
  });
};
export const useOrder = (id: OrderId | null) => {
  const api = useApi();
  return useQuery({
    queryKey: commerceKeys.order(id ?? ""),
    queryFn: () => api.order(id!),
    enabled: !!id,
  });
};
export const usePaymentQuote = (q: { invoiceId?: Id<"invoice">; orderId?: OrderId } | null) => {
  const api = useApi();
  return useQuery({
    queryKey: commerceKeys.quote(q ?? {}),
    queryFn: () => api.paymentQuote(q!),
    enabled: !!q && !!(q.invoiceId || q.orderId),
  });
};
export const useMyCases = () => {
  const api = useApi();
  return useQuery({ queryKey: commerceKeys.cases, queryFn: () => api.myCases() });
};
export const useResolutionCase = (id: CaseId | null) => {
  const api = useApi();
  return useQuery({
    queryKey: commerceKeys.case(id ?? ""),
    queryFn: () => api.resolutionCase(id!),
    enabled: !!id,
  });
};

// --- family writes ------------------------------------------------------------------------------
export const useAddPaymentMethod = () => useCommerceWrite("addPaymentMethod");
export const useSetDefaultPaymentMethod = () => useCommerceWrite("setDefaultPaymentMethod");
export const useSetAutopay = () => useCommerceWrite("setAutopay");
export const useRemovePaymentMethod = () => useCommerceWrite("removePaymentMethod");
/**
 * Pay with wallet credit first and the rest by card. The answer can carry the PaymentIntent's
 * `clientSecret` (a bearer secret for the device's card sheet): cache time zero (ACA-676).
 */
export const usePayWithSplit = () => useCommerceWrite("payWithSplit", { gcTime: 0 });
/** A SetupIntent for the card sheet; its `clientSecret` is a bearer secret: cache time zero (ACA-676). */
export const useCreateCardSetup = () => useCommerceWrite("createCardSetup", { gcTime: 0 });
export const useRequestRefund = () => useCommerceWrite("requestRefund");
export const useRequestReturn = () => useCommerceWrite("requestReturn");
export const useOpenCase = () => useCommerceWrite("openCase");
export const useReplyToCase = () => useCommerceWrite("replyToCase");
export const useFreezeMembership = () => useCommerceWrite("freezeMembership");

// --- console reads ------------------------------------------------------------------------------
export const useAdminOrders = (q?: {
  status?: OrderStatus;
  kind?: OrderKind;
  payerUserId?: Id<"user">;
}) => {
  const api = useApi();
  return useQuery({ queryKey: commerceKeys.adminOrders(q), queryFn: () => api.adminOrders(q) });
};
export const useAdminProducts = () => {
  const api = useApi();
  return useQuery({
    queryKey: commerceKeys.products,
    queryFn: () => api.adminProducts(),
    staleTime: 5 * 60_000,
  });
};
export const useAdminPayers = (q?: { q?: string; limit?: number; ids?: readonly string[] }) => {
  const api = useApi();
  return useQuery({ queryKey: commerceKeys.payers(q), queryFn: () => api.adminPayers(q) });
};
/** Live pricing preview for a draft (discounts, sibling rule, VAT per line, issuer). */
export const useOrderQuote = (draft: OrderDraft | null) => {
  const api = useApi();
  return useQuery({
    queryKey: commerceKeys.orderQuote(draft ?? ({} as OrderDraft)),
    queryFn: () => api.quoteOrder(draft!),
    enabled: !!draft && draft.lines.length > 0,
    placeholderData: (prev) => prev,
  });
};
export const useAdminRefunds = (status?: Refund["status"]) => {
  const api = useApi();
  return useQuery({
    queryKey: commerceKeys.refunds(status),
    queryFn: () => api.adminRefunds(status ? { status } : undefined),
  });
};
export const useAdminReturns = (status?: ReturnStatus) => {
  const api = useApi();
  return useQuery({
    queryKey: commerceKeys.returns(status),
    queryFn: () => api.adminReturns(status ? { status } : undefined),
  });
};
export const useAdminDisputes = () => {
  const api = useApi();
  return useQuery({ queryKey: commerceKeys.disputes, queryFn: () => api.adminDisputes() });
};
export const useAdminCases = (q?: { status?: CaseStatus; assigneeUserId?: Id<"user"> }) => {
  const api = useApi();
  return useQuery({ queryKey: commerceKeys.adminCases(q), queryFn: () => api.adminCases(q) });
};
export const useAdminAssignees = () => {
  const api = useApi();
  return useQuery({
    queryKey: commerceKeys.assignees,
    queryFn: () => api.adminAssignees(),
    staleTime: 5 * 60_000,
  });
};
export const useAdminWallets = () => {
  const api = useApi();
  return useQuery({ queryKey: commerceKeys.wallets, queryFn: () => api.adminWallets() });
};
export const useAdminWalletActivity = (payerUserId?: Id<"user">) => {
  const api = useApi();
  return useQuery({
    queryKey: commerceKeys.walletActivity(payerUserId),
    queryFn: () => api.adminWalletActivity(payerUserId ? { payerUserId } : undefined),
  });
};
export const useAdminWallet = (payerUserId: Id<"user"> | null) => {
  const api = useApi();
  return useQuery({
    queryKey: commerceKeys.adminWallet(payerUserId ?? ""),
    queryFn: () => api.adminWallet(payerUserId!),
    enabled: !!payerUserId,
  });
};
export const useAdminLedgerSummary = () => {
  const api = useApi();
  return useQuery({ queryKey: commerceKeys.ledger, queryFn: () => api.adminLedgerSummary() });
};
export const useAdminDiscounts = () => {
  const api = useApi();
  return useQuery({ queryKey: commerceKeys.discounts, queryFn: () => api.adminDiscounts() });
};
export const useAdminPaymentPlans = () => {
  const api = useApi();
  return useQuery({ queryKey: commerceKeys.plans, queryFn: () => api.adminPaymentPlans() });
};
export const useAdminDunning = () => {
  const api = useApi();
  return useQuery({ queryKey: commerceKeys.dunning, queryFn: () => api.adminDunning() });
};
export const useCommerceSettings = () => {
  const api = useApi();
  return useQuery({ queryKey: commerceKeys.settings, queryFn: () => api.commerceSettings() });
};
/** Spec 058 E.43 — credit burn forecast (finance; entitlements.view). */
export const useCreditForecast = () => {
  const api = useApi();
  return useQuery({ queryKey: commerceKeys.creditForecast, queryFn: () => api.creditForecast() });
};
/** Spec 058 — seats + the bookings the caller may see on a bookable session. */
export const useSessionBookings = (eventId: string | null) => {
  const api = useApi();
  return useQuery({
    queryKey: commerceKeys.sessionBookings(eventId ?? ""),
    queryFn: () => api.sessionBookings(eventId!),
    enabled: !!eventId,
  });
};
/** Spec 058 AC-10 — what would pay for the booking (null input = nothing to quote yet). */
export const useSessionBookingQuote = (
  q: Parameters<AcademorixClient["sessionBookingQuote"]>[0] | null,
) => {
  const api = useApi();
  return useQuery({
    queryKey: commerceKeys.sessionBookingQuote(q ?? {}),
    queryFn: () => api.sessionBookingQuote(q!),
    enabled: !!q,
  });
};
/** Spec 058 E.39 — a full session's waitlist (families: their own places). */
export const useSessionWaitlist = (eventId: string | null) => {
  const api = useApi();
  return useQuery({
    queryKey: commerceKeys.sessionWaitlist(eventId ?? ""),
    queryFn: () => api.sessionWaitlist(eventId!),
    enabled: !!eventId,
  });
};
/** Spec 058 E.37 — suggest an injury pause from the medical status word (staff). */
export const useMembershipPauseSuggestion = (membershipId: string | null) => {
  const api = useApi();
  return useQuery({
    queryKey: commerceKeys.pauseSuggestion(membershipId ?? ""),
    queryFn: () => api.membershipPauseSuggestion(membershipId!),
    enabled: !!membershipId,
  });
};
/** Spec 058 E.41 — utilisation, earned revenue, unit roll-forward and per-session rows. */
export const useSessionReport = (
  q: Parameters<AcademorixClient["sessionReport"]>[0],
  opts?: { enabled?: boolean },
) => {
  const api = useApi();
  return useQuery({
    queryKey: commerceKeys.sessionReport(q),
    queryFn: () => api.sessionReport(q),
    enabled: opts?.enabled ?? true,
  });
};
/**
 * Spec 058 E.41 — the session report as a CSV. A mutation, not a query: every export is audited
 * on the server, so it is taken on a press, never on mount, and never cached.
 */
export const useSessionReportCsv = () => {
  const api = useApi();
  return useMutation({
    mutationFn: (q: Parameters<AcademorixClient["sessionReportCsv"]>[0]) => api.sessionReportCsv(q),
    gcTime: 0,
  });
};
/** Row 2.48 — entered exchange rates (finance.manage). */
export const useFxRates = (opts?: { enabled?: boolean }) => {
  const api = useApi();
  return useQuery({
    queryKey: commerceKeys.fxRates,
    queryFn: () => api.fxRates(),
    enabled: opts?.enabled ?? true,
  });
};
/** Spec 058 E.44 — null `recommendation` (or `enabled: false`) means show nothing. */
export const useMembershipRecommendation = (membershipId: string | null) => {
  const api = useApi();
  return useQuery({
    queryKey: commerceKeys.recommendation(membershipId ?? ""),
    queryFn: () => api.membershipRecommendation(membershipId!),
    enabled: !!membershipId,
  });
};
export const useInvoicingSettings = () => {
  const api = useApi();
  return useQuery({ queryKey: commerceKeys.invoicing, queryFn: () => api.invoicingSettings() });
};
export const useZatcaPreview = (q: { invoiceId?: Id<"invoice">; orderId?: OrderId } | null) => {
  const api = useApi();
  return useQuery({
    queryKey: commerceKeys.zatca(q ?? {}),
    queryFn: () => api.zatcaPreview(q!),
    enabled: !!q && !!(q.invoiceId || q.orderId),
  });
};
/**
 * Fetch an invoice's PDF on demand (a download button). A read, so no idempotency key and no
 * cache: the file is built per request and handed straight to the save / share sheet.
 */
export const useInvoicePdf = () => {
  const api = useApi();
  return useMutation({
    mutationFn: (q: { invoiceId: Id<"invoice">; lang: "en" | "ar" }) => api.invoicePdf(q),
  });
};

/** A credit note's PDF on demand (a download link), like `useInvoicePdf`. */
export const useCreditNotePdf = () => {
  const api = useApi();
  return useMutation({
    mutationFn: (q: { creditNoteId: string; lang: "en" | "ar" }) => api.creditNotePdf(q),
  });
};
/**
 * The academy's VAT answer and reminders (`finance.manage`). `enabled: false` for roles that can't
 * read it, so nothing is fetched and no banner shows.
 */
export const useVatStatus = (opts?: { enabled?: boolean }) => {
  const api = useApi();
  return useQuery({
    queryKey: commerceKeys.vatStatus,
    queryFn: () => api.vatStatus(),
    enabled: opts?.enabled ?? true,
    retry: false,
  });
};
/** Finance alerts, open ones first (`finance.manage`). */
export const useFinanceAlerts = (opts?: { enabled?: boolean }) => {
  const api = useApi();
  return useQuery({
    queryKey: commerceKeys.financeAlerts,
    queryFn: () => api.financeAlerts(),
    enabled: opts?.enabled ?? true,
  });
};
/** The cash / transfer / terminal payments recorded on one invoice (null = nothing fetched). */
export const useInvoicePayments = (invoiceId: Id<"invoice"> | null) => {
  const api = useApi();
  return useQuery({
    queryKey: commerceKeys.invoicePayments(invoiceId ?? ""),
    queryFn: () => api.invoicePayments(invoiceId!),
    enabled: !!invoiceId,
  });
};

// --- console writes -----------------------------------------------------------------------------
// Console invoices (Finance › Invoices)
export const useIssueInvoice = () => useCommerceWrite("issueInvoice");
export const useImportOpeningBalances = () => useCommerceWrite("importOpeningBalances");
export const useRecordInvoicePayment = () => useCommerceWrite("recordInvoicePayment");
export const useVoidInvoices = () => useCommerceWrite("voidInvoices");
export const useRemindInvoices = () => useCommerceWrite("remindInvoices");
/** A desk order creates an invoice: tried at once, never paused and sent after the cashier left. */
export const useCreateOrder = () => useCommerceWrite("createOrder", { networkMode: "always" });
export const useTransitionOrders = () => useCommerceWrite("transitionOrders");
/** Reception: settle an invoiced order by cash or card terminal (`payments.record_desk`). */
export const useRecordDeskPayment = () =>
  useCommerceWrite("recordDeskPayment", { networkMode: "always" });
/**
 * Reception: the order payer's saved cards (brand + last 4) for "Card on file" (ACA-2442). Null
 * until there is an order to charge; `payments.record_desk` only.
 */
export const useDeskSavedCards = (orderId: OrderId | null) => {
  const api = useApi();
  return useQuery({
    queryKey: commerceKeys.deskSavedCards(orderId ?? ""),
    queryFn: () => api.deskSavedCards(orderId!),
    enabled: !!orderId,
  });
};
/**
 * Reception without an open till: charge the payer's saved card with their consent (ACA-2442).
 * On an open till use `useTakeTillPayment` with `card_on_file` (the till keeps the receipt).
 */
export const useChargeDeskCardOnFile = () => useCommerceWrite("chargeDeskCardOnFile");
/**
 * Reception: a hosted pay link / QR for an open invoice (a fresh key per press). Its URL is a bearer
 * secret: cache time zero, so the settled answer leaves the mutation cache as soon as nothing watches
 * it, even when the sheet closed while the request ran (the screen's own drop only knows a URL it
 * already holds).
 */
export const useCreateInvoicePaymentLink = () =>
  useCommerceWrite("createInvoicePaymentLink", { gcTime: 0 });
/**
 * The payer's own pay link for an open invoice (opens the browser pay page; mobile cards in
 * production). A fresh key per press; the URL is shown once. Surface `ApiError` messages with a toast.
 */
export const useCreateMyInvoicePayLink = () =>
  useCommerceWrite("createMyInvoicePayLink", { gcTime: 0 });
export const useIssueRefund = () => useCommerceWrite("issueRefund");
/**
 * The owner's VAT answer for a business entity (`PUT /account/entities/:id/vat-status`): "Not
 * registered yet" or registered with a tax number and the day VAT applies from. Refreshes the
 * entities (under "admin") and the console's VAT reminders (under "commerce").
 */
export const useSetEntityVatStatus = () => useCommerceWrite("setEntityVatStatus");
/** A cash / bank transfer / terminal refund was handed back (`invoices.refund`). */
export const useMarkRefundPaidOut = () => useCommerceWrite("markRefundPaidOut");
/** Resolve a finance alert with a note (finance.manage). */
export const useResolveFinanceAlert = () => useCommerceWrite("resolveFinanceAlert");
/** Reverse a recorded cash / transfer / terminal payment (a reason is required; irreversible). */
export const useReverseInvoicePayment = () => useCommerceWrite("reverseInvoicePayment");
/** Credit the unpaid balance of a part-paid invoice (a credit note; no money moves). */
export const useCreditInvoiceBalance = () => useCommerceWrite("creditInvoiceBalance");
/** The accountant's CSV of invoices and credit notes in a period (audited; built on the server). */
export const useExportTaxDocuments = () => useCommerceWrite("exportTaxDocuments");
export const useDecideRefunds = () => useCommerceWrite("decideRefunds");
export const useAdvanceReturns = () => useCommerceWrite("advanceReturns");
export const useAddDisputeEvidence = () => useCommerceWrite("addDisputeEvidence");
export const useSubmitDisputeEvidence = () => useCommerceWrite("submitDisputeEvidence");
export const useAcceptDisputes = () => useCommerceWrite("acceptDisputes");
export const useCreateCase = () => useCommerceWrite("createCase");
export const useUpdateCase = () => useCommerceWrite("updateCase");
export const useAssignCases = () => useCommerceWrite("assignCases");
export const useAdjustWallet = () => useCommerceWrite("adjustWallet");
export const useUpsertDiscount = () => useCommerceWrite("upsertDiscount");
/** Create or edit a fee (membership) plan; the plan list and the memberships refresh. */
export const useUpsertPlan = () => useCommerceWrite("upsertPlan");
export const useSetDiscountsActive = () => useCommerceWrite("setDiscountsActive");
export const useCreatePaymentPlan = () => useCommerceWrite("createPaymentPlan");
export const useCancelPaymentPlans = () => useCommerceWrite("cancelPaymentPlans");
export const useUpdateCommerceSettings = () => useCommerceWrite("updateCommerceSettings");
/** Spec 058 E.43 — upcoming sessions likely to fill (events.manage). */
export const useSessionFillForecast = () => {
  const api = useApi();
  return useQuery({ queryKey: commerceKeys.sessionFill, queryFn: () => api.sessionFillForecast() });
};
export const useUpdateZatcaProfile = () => useCommerceWrite("updateZatcaProfile");
export const useSetFxRate = () => useCommerceWrite("setFxRate");
// Spec 058: bookings and waitlists move units and seats — money roots refresh.
export const useBookSession = () => useCommerceWrite("bookSession");
export const useCancelSessionBooking = () => useCommerceWrite("cancelSessionBooking");
export const useJoinSessionWaitlist = () => useCommerceWrite("joinSessionWaitlist");
export const useLeaveSessionWaitlist = () => useCommerceWrite("leaveSessionWaitlist");

// --- spec 058 Phase 1c (row 15.18) ---------------------------------------------------------------
/** E.25: session packs on sale (family). */
export const usePackCatalogue = () => {
  const api = useApi();
  return useQuery({ queryKey: commerceKeys.packs, queryFn: () => api.packCatalogue() });
};
/** E.25: the extra sessions the caller pays for (family). */
export const useMyExtras = () => {
  const api = useApi();
  return useQuery({ queryKey: commerceKeys.myExtras, queryFn: () => api.myExtras() });
};
/** E.25: a child's extra-session authorizations (the payer's own; staff see every payer's). */
export const useExtraAuthorizations = (athleteId: string | null) => {
  const api = useApi();
  return useQuery({
    queryKey: commerceKeys.extraAuthorizations(athleteId ?? ""),
    queryFn: () => api.extraAuthorizations(athleteId!),
    enabled: !!athleteId,
  });
};
export const useBuyPack = () => useCommerceWrite("buyPack");
export const useGiveExtraAuthorization = () => useCommerceWrite("giveExtraAuthorization");
export const useRevokeExtraAuthorization = () => useCommerceWrite("revokeExtraAuthorization");

/** E.26: plans, packs and PAYG rates with today's and scheduled prices (pricing.manage). */
export const usePricingOffers = (opts?: { enabled?: boolean }) => {
  const api = useApi();
  return useQuery({
    queryKey: commerceKeys.pricingOffers,
    queryFn: () => api.pricingOffers(),
    enabled: opts?.enabled ?? true,
  });
};
/** E.26: one offer's whole version timeline, newest first. */
export const usePriceVersions = (offerId: string | null) => {
  const api = useApi();
  return useQuery({
    queryKey: commerceKeys.priceVersions(offerId ?? ""),
    queryFn: () => api.priceVersions(offerId!),
    enabled: !!offerId,
  });
};
export const useCreditRules = (opts?: { enabled?: boolean }) => {
  const api = useApi();
  return useQuery({
    queryKey: commerceKeys.creditRules,
    queryFn: () => api.creditRules(),
    enabled: opts?.enabled ?? true,
  });
};
/** E.26: booking-policy versions and today's booking.* settings. */
export const useBookingPolicyVersions = (opts?: { enabled?: boolean }) => {
  const api = useApi();
  return useQuery({
    queryKey: commerceKeys.bookingPolicyVersions,
    queryFn: () => api.bookingPolicyVersions(),
    enabled: opts?.enabled ?? true,
  });
};
export const usePublishPriceVersion = () => useCommerceWrite("publishPriceVersion");
export const useArchivePriceVersion = () => useCommerceWrite("archivePriceVersion");
export const useCreatePaygRate = () => useCommerceWrite("createPaygRate");
/** Settings › Pricing: a new membership plan / session pack (discounts.manage); prices then change by version. */
export const useCreateMembershipPlan = () => useCommerceWrite("createMembershipPlan");
export const useCreateSessionPack = () => useCommerceWrite("createSessionPack");
export const useArchivePaygRate = () => useCommerceWrite("archivePaygRate");
export const usePublishCreditRule = () => useCommerceWrite("publishCreditRule");
export const useArchiveCreditRule = () => useCommerceWrite("archiveCreditRule");
export const usePublishPolicyVersion = () => useCommerceWrite("publishPolicyVersion");
export const useArchivePolicyVersion = () => useCommerceWrite("archivePolicyVersion");

/** E.27: Finance › Entitlements — one row per player holding units (entitlements.view). */
export const useEntitlementPlayers = (q?: { athleteId?: string }) => {
  const api = useApi();
  return useQuery({
    queryKey: commerceKeys.entitlementPlayers(q ?? {}),
    queryFn: () => api.entitlementPlayers(q),
  });
};
/** E.27: one player's cycle, lots, reservations and unit history. */
export const usePlayerEntitlements = (athleteId: string | null) => {
  const api = useApi();
  return useQuery({
    queryKey: commerceKeys.playerEntitlements(athleteId ?? ""),
    queryFn: () => api.playerEntitlements(athleteId!),
    enabled: !!athleteId,
  });
};
/** E.17: the unused-credit liability still deferred, per currency. */
export const useDeferredRevenue = (opts?: { enabled?: boolean }) => {
  const api = useApi();
  return useQuery({
    queryKey: commerceKeys.deferredRevenue,
    queryFn: () => api.deferredRevenue(),
    enabled: opts?.enabled ?? true,
  });
};
export const useAdjustEntitlement = () => useCommerceWrite("adjustEntitlement");
export const useGrantEntitlementException = () => useCommerceWrite("grantEntitlementException");

/** E.28: extra sessions for staff (the queue's open ones, or history by status / player). */
export const useStaffExtras = (q?: { status?: string; athleteId?: string }) => {
  const api = useApi();
  return useQuery({
    queryKey: commerceKeys.staffExtras(q ?? {}),
    queryFn: () => api.staffExtras(q),
  });
};
/** E.28 / E.31: offline attendance conflicts and unresolved reservations. */
export const useEntitlementExceptions = (
  q?: Parameters<AcademorixClient["entitlementExceptions"]>[0],
) => {
  const api = useApi();
  return useQuery({
    queryKey: commerceKeys.entitlementExceptions(q ?? {}),
    queryFn: () => api.entitlementExceptions(q),
  });
};
export const useDecideExtras = () => useCommerceWrite("decideExtras");
export const useResolveEntitlementExceptions = () =>
  useCommerceWrite("resolveEntitlementExceptions");

/** ZATCA Phase 2: onboard an entity with the OTP the owner generated in the Fatoora portal. */
export const useOnboardZatca = () => useCommerceWrite("onboardZatca");
export const useZatcaSubmissions = (status?: string) => {
  const api = useApi();
  return useQuery({
    queryKey: [...commerceKeys.invoicing, "zatca-submissions", status ?? "all"],
    queryFn: () => api.zatcaSubmissions(status ? { status } : undefined),
  });
};
/** Non-production only: report a signed sample to the Fatoora sandbox. */
export const useZatcaSandboxCheck = () => {
  const api = useApi();
  return useMutation({ mutationFn: (i: { entityId: string }) => api.zatcaSandboxCheck(i) });
};

// --- schools that pay (ACA-783; finance.manage at the academy root) ----------------------------
export const useBillingAccounts = () => {
  const api = useApi();
  return useQuery({ queryKey: commerceKeys.schools, queryFn: () => api.adminBillingAccounts() });
};
/** The athletes on one account with their shares (null: not chosen yet). */
export const useBillingAccountAthletes = (accountId: string | null) => {
  const api = useApi();
  return useQuery({
    queryKey: commerceKeys.schoolAthletes(accountId ?? ""),
    queryFn: accountId ? () => api.billingAccountAthletes(accountId) : skipToken,
  });
};
/** One account's purchase orders with what each drew (null: not chosen yet). */
export const useSchoolPurchaseOrders = (accountId: string | null) => {
  const api = useApi();
  return useQuery({
    queryKey: commerceKeys.schoolPurchaseOrders(accountId ?? ""),
    queryFn: accountId ? () => api.adminPurchaseOrders(accountId) : skipToken,
  });
};
/** One account's invoices and what it still owes (null: not chosen yet). */
export const useSchoolInvoices = (accountId: string | null) => {
  const api = useApi();
  return useQuery({
    queryKey: commerceKeys.schoolInvoices(accountId ?? ""),
    queryFn: accountId ? () => api.schoolInvoices(accountId) : skipToken,
  });
};
/** How a charge divides between the schools and each family, worked out by the server. */
export const useSchoolSplitQuote = (input: SchoolSplitInput | null) => {
  const api = useApi();
  return useQuery({
    queryKey: commerceKeys.schoolSplitQuote(input),
    queryFn: input && input.athletes.length ? () => api.quoteSchoolSplit(input) : skipToken,
    placeholderData: (prev) => prev,
  });
};
export const useSaveBillingAccount = () => useCommerceWrite("saveBillingAccount");
export const useAttachBillingAccountAthlete = () => useCommerceWrite("attachBillingAccountAthlete");
export const useDetachBillingAccountAthlete = () => useCommerceWrite("detachBillingAccountAthlete");
export const useSavePurchaseOrder = () => useCommerceWrite("savePurchaseOrder");
export const useIssueSchoolInvoice = () => useCommerceWrite("issueSchoolInvoice");
export const useIssueSchoolSplitCharge = () => useCommerceWrite("issueSchoolSplitCharge");
