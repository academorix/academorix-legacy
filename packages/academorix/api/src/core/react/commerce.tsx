import type { Id, OrderId, OrderStatus, Refund, ReturnStatus } from "@academorix/domain";
import { skipToken, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { AcademorixClient } from "../client";
import type { OrderDraft, SchoolSplitInput } from "../money/commerce";
import {
  useAdminRefundList,
  useAdminReturnList,
  useAdminWalletActivityFor,
  useBookingPolicyVersionsWhen,
  useCreditRulesWhen,
  useDeferredRevenueWhen,
  useFinanceAlertsWhen,
  useFxRatesWhen,
  useMyOrderList,
  usePaymentQuoteFor,
  usePricingOffersWhen,
  useSessionReportWhen,
  useVatStatusWhen,
  useZatcaPreviewFor,
  useZatcaSubmissionList,
} from "../generated/hooks/commerce";
import { useApi } from "./api-context";
import { useIdempotentWrite } from "./idempotent-write";
import { refreshReportsAfterMoney } from "./reports-refresh";

/*
 * Commerce hooks. Every key sits under "commerce" (family + console reads); a commerce
 * write refreshes every "commerce" read plus the billing reads it touches (invoices,
 * the family overview, console invoice lists), so a split payment updates the wallet,
 * the order timeline and the invoice at once.
 *
 * Generated (ACA-183): the 52 reads come from `generated/hooks/commerce.ts` (`pnpm gen:hooks`;
 * 52 GET entries of resource "commerce" in services/endpoints.json, the "commerce" domain of
 * hooks.config.json), each keyed ["commerce", <name>, params] so a money write still refreshes
 * them through the "commerce" root. This file keeps the names and arguments screens import: a
 * one-line wrapper where the old argument differs (a bare status, `opts.enabled`, a quote that
 * needs an invoice or an order).
 *
 * Stays here, with its reason:
 *   - the writes (`useCommerceWrite`): every money write also looks at the reports again once the
 *     projection has caught up (`refreshReportsAfterMoney`, ACA-1917), which a generated write
 *     cannot do; some take `gcTime: 0` (a pay link is a bearer secret) or `networkMode: "always"`.
 *   - `useOrderQuote`: a POST read (the draft is the body), which the registry counts as a write.
 *   - `useInvoicePdf`, `useCreditNotePdf`: a download on demand from a button, never cached.
 *   - `useZatcaSandboxCheck`: a non-production check that changes nothing (no key, no refresh).
 *   - the schools that pay (ACA-783: billing accounts, their athletes, purchase orders, invoices,
 *     the split quote): no registry rows yet (they came after ACA-183's commerce move).
 */
export * from "../generated/hooks/commerce";

/**
 * The commerce key roots, kept for callers that invalidate by prefix. The generated reads are
 * keyed ["commerce", <name>, params] (`generated/query-keys.ts`); every one sits under "commerce".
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
  /** The academy's card terminal (Stripe Terminal, ACA-2792 wave h5). */
  terminal: ["commerce", "admin", "terminal"] as const,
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
  const qc = useQueryClient();
  return useIdempotentWrite(method, {
    roots: MONEY_ROOTS,
    ...(opts.gcTime !== undefined ? { gcTime: opts.gcTime } : {}),
    ...(opts.networkMode ? { networkMode: opts.networkMode } : {}),
    options: {
      // The reports projection catches up a moment after the write: look again (reports-refresh.ts).
      onSettled: () => {
        refreshReportsAfterMoney(qc);
      },
    },
  });
}

// --- reads that keep their old argument (the generated hook beside it takes the client's input) ---
export const useMyOrders = (status?: OrderStatus) =>
  useMyOrderList(status ? { status } : undefined);
/** Nothing is fetched until the quote names an invoice or an order. */
export const usePaymentQuote = (q: { invoiceId?: Id<"invoice">; orderId?: OrderId } | null) =>
  usePaymentQuoteFor(q && (q.invoiceId || q.orderId) ? q : null);
export const useAdminRefunds = (status?: Refund["status"]) =>
  useAdminRefundList(status ? { status } : undefined);
export const useAdminReturns = (status?: ReturnStatus) =>
  useAdminReturnList(status ? { status } : undefined);
export const useAdminWalletActivity = (payerUserId?: Id<"user">) =>
  useAdminWalletActivityFor(payerUserId ? { payerUserId } : undefined);
/** Spec 058 E.41 — utilisation, earned revenue, unit roll-forward and per-session rows. */
export const useSessionReport = (
  q: Parameters<AcademorixClient["sessionReport"]>[0],
  opts?: { enabled?: boolean },
) => useSessionReportWhen(q, opts?.enabled ?? true);
/** Row 2.48 — entered exchange rates (finance.manage). */
export const useFxRates = (opts?: { enabled?: boolean }) => useFxRatesWhen(opts?.enabled ?? true);
/** ZATCA preview of an invoice or an order; nothing is fetched until it names one. */
export const useZatcaPreview = (q: { invoiceId?: Id<"invoice">; orderId?: OrderId } | null) =>
  useZatcaPreviewFor(q && (q.invoiceId || q.orderId) ? q : null);
/**
 * The academy's VAT answer and reminders (`finance.manage`). `enabled: false` for roles that can't
 * read it, so nothing is fetched and no banner shows. A failure is an answer: no retry.
 */
export const useVatStatus = (opts?: { enabled?: boolean }) =>
  useVatStatusWhen(opts?.enabled ?? true);
/** Finance alerts, open ones first (`finance.manage`). */
export const useFinanceAlerts = (opts?: { enabled?: boolean }) =>
  useFinanceAlertsWhen(opts?.enabled ?? true);
/** E.26: plans, packs and PAYG rates with today's and scheduled prices (pricing.manage). */
export const usePricingOffers = (opts?: { enabled?: boolean }) =>
  usePricingOffersWhen(opts?.enabled ?? true);
export const useCreditRules = (opts?: { enabled?: boolean }) =>
  useCreditRulesWhen(opts?.enabled ?? true);
/** E.26: booking-policy versions and today's booking.* settings. */
export const useBookingPolicyVersions = (opts?: { enabled?: boolean }) =>
  useBookingPolicyVersionsWhen(opts?.enabled ?? true);
/** E.17: the unused-credit liability still deferred, per currency. */
export const useDeferredRevenue = (opts?: { enabled?: boolean }) =>
  useDeferredRevenueWhen(opts?.enabled ?? true);
export const useZatcaSubmissions = (status?: string) =>
  useZatcaSubmissionList(status ? { status } : undefined);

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
 * Reception without an open till: charge the payer's saved card with their consent (ACA-2442).
 * On an open till use `useTakeTillPayment` with `card_on_file` (the till keeps the receipt).
 */
export const useChargeDeskCardOnFile = () => useCommerceWrite("chargeDeskCardOnFile");
/**
 * The academy's card terminal (Stripe Terminal, ACA-2792 wave h5): the Ops switch, whether Stripe offers Terminal in
 * the academy's Stripe account country (not the UAE or Qatar today), the account and the reader location. The desk
 * offers "Tap to Pay" only while `ready`; the server decides, the app never recomputes it.
 */
export const useTerminalStatus = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: commerceKeys.terminal,
    queryFn: () => api.terminalStatus(),
    enabled,
  });
};
/** Payment settings: set the card terminal's reader location on the academy's Stripe account (`finance.manage`). */
export const useSetTerminalLocation = () => useCommerceWrite("setTerminalLocation");
/**
 * The connection token the desk hardware home hands the Stripe Terminal SDK whenever the SDK asks (a fresh key per
 * ask). A bearer secret: cache time zero, refreshes nothing, tried at once.
 */
export const useTerminalConnectionToken = () =>
  useIdempotentWrite("terminalConnectionToken", { roots: [], gcTime: 0, networkMode: "always" });
/**
 * Reception: start a card-present payment for an order's amount due; the answer's client secret goes to the Stripe
 * Terminal SDK only (cache time zero). The invoice settles when the provider confirms.
 */
export const useStartTerminalPayment = () =>
  useCommerceWrite("startTerminalPayment", { gcTime: 0, networkMode: "always" });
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
export const useUpdateZatcaProfile = () => useCommerceWrite("updateZatcaProfile");
export const useSetFxRate = () => useCommerceWrite("setFxRate");
// Spec 058: bookings and waitlists move units and seats — money roots refresh.
export const useBookSession = () => useCommerceWrite("bookSession");
export const useCancelSessionBooking = () => useCommerceWrite("cancelSessionBooking");
export const useJoinSessionWaitlist = () => useCommerceWrite("joinSessionWaitlist");
export const useLeaveSessionWaitlist = () => useCommerceWrite("leaveSessionWaitlist");

// --- spec 058 Phase 1c (row 15.18) ---------------------------------------------------------------
export const useBuyPack = () => useCommerceWrite("buyPack");
export const useGiveExtraAuthorization = () => useCommerceWrite("giveExtraAuthorization");
export const useRevokeExtraAuthorization = () => useCommerceWrite("revokeExtraAuthorization");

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

export const useAdjustEntitlement = () => useCommerceWrite("adjustEntitlement");
export const useGrantEntitlementException = () => useCommerceWrite("grantEntitlementException");

export const useDecideExtras = () => useCommerceWrite("decideExtras");
export const useResolveEntitlementExceptions = () =>
  useCommerceWrite("resolveEntitlementExceptions");

/** ZATCA Phase 2: onboard an entity with the OTP the owner generated in the Fatoora portal. */
export const useOnboardZatca = () => useCommerceWrite("onboardZatca");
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
