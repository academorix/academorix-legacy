import type { AcademorixClient } from "../client";
import type { TenancySnapshot } from "../tenancy";
import type Client from "../generated/encore-client";

/*
 * The method map: which contract methods are served by an Encore endpoint. A method listed
 * here is `http` once its service is switched on (`DEFAULT_HTTP_SERVICES`, or the app's
 * `…_API_SERVICES` env); every other method of `AcademorixClient` falls back to the fixture
 * (`coverage.ts` derives the report from this table — keep it the only source).
 *
 * Why per service and not per method: a screen reads and writes the same records. Reading
 * athletes from the fixture and enrolling one over http would send a fixture id to the real
 * database. A service is switched on by default only when its reads are mapped too.
 *
 * Adding one when a backend agent lands an endpoint:
 *   1. `pnpm --filter @academorix/backend gen:client` (the generated client gains the method);
 *   2. the service's wire type is checked against the contract in `services/lib/contracts.test.ts`;
 *   3. one entry below, then `pnpm api:coverage` and the table in TASKS.md.
 *
 * Wire types widen branded ids and literal unions to `string`; the contract check (2) is what
 * makes the `wire()` cast below honest.
 */

export interface RouteContext {
  /** The generated Encore client, already wired with auth, scope header, retries. */
  readonly enc: Client;
  /** Remember the latest tenancy snapshot (drives `me().activeTenantId` and the fixture shadow). */
  tenancyChanged(snapshot: TenancySnapshot): void;
}

export interface HttpRoute<K extends keyof AcademorixClient> {
  /** The Encore service that serves it — the unit `areas` switches on (see `client.ts`). */
  service: string;
  /** `METHOD /path` — shown in the coverage report. */
  endpoint: string;
  impl: (ctx: RouteContext) => AcademorixClient[K];
}

export type HttpRoutes = { [K in keyof AcademorixClient]?: HttpRoute<K> };

/** Wire → contract. See the header: the contract check lives in the backend. */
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
const orUndefined = <T>(v: T | null | undefined): T | undefined => v ?? undefined;

/**
 * Services whose contract reads AND writes are all mapped, so they are coherent over http.
 * The rest are mapped (`ready` in the coverage report) but stay on the fixture until their
 * read models land: pass `services: "all"` (or a list) to try them.
 */
export const DEFAULT_HTTP_SERVICES: readonly string[] = ["tenancy", "identity", "audit"];

export const HTTP_ROUTES: HttpRoutes = {
  // --- tenancy (services/tenancy) + identity.switchTenant --------------------------------
  tenancy: {
    service: "tenancy",
    endpoint: "GET /tenancy/context",
    impl: (c) => async () => {
      const s = await wire<TenancySnapshot>(c.enc.tenancy.context());
      c.tenancyChanged(s);
      return s;
    },
  },
  switchTenant: {
    service: "identity",
    endpoint: "POST /identity/switch-tenant",
    impl: (c) => async (input) => {
      const s = await wire<TenancySnapshot>(
        c.enc.identity.switchTenant({
          idempotencyKey: input.idempotencyKey,
          tenantId: input.tenantId,
        }),
      );
      c.tenancyChanged(s);
      return s;
    },
  },
  saveScopeNode: {
    service: "tenancy",
    endpoint: "POST /tenancy/scopes",
    impl: (c) => (input) =>
      wire(
        c.enc.tenancy.saveScopeNode({
          idempotencyKey: input.idempotencyKey,
          ...(input.id ? { id: input.id } : {}),
          type: input.type,
          parentId: input.parentId,
          name: input.name,
        }),
      ),
  },
  setScopeLevels: {
    service: "tenancy",
    endpoint: "POST /tenancy/scope-levels",
    impl: (c) => (input) =>
      wire(
        c.enc.tenancy.setScopeLevels({
          idempotencyKey: input.idempotencyKey,
          config: input.config as Parameters<Client["tenancy"]["setScopeLevels"]>[0]["config"],
          dryRun: input.dryRun,
        }),
      ),
  },

  // --- account + business entities (services/tenancy/account.ts) ------------------------
  account: {
    service: "tenancy",
    endpoint: "GET /account",
    impl: (c) => () => wire(c.enc.tenancy.account()),
  },
  renameAccount: {
    service: "tenancy",
    endpoint: "PATCH /account",
    impl: (c) => (input) => wire(c.enc.tenancy.renameAccount({ ...input })),
  },
  scopeSettings: {
    service: "tenancy",
    endpoint: "GET /settings/:key",
    impl: (c) => async (key) => wire((await c.enc.tenancy.scopeSettings(key)).values),
  },
  saveScopeSettings: {
    service: "tenancy",
    endpoint: "PATCH /settings/:key",
    impl: (c) => async (input) =>
      wire(
        (
          await c.enc.tenancy.saveScopeSettings(input.key, {
            idempotencyKey: input.idempotencyKey,
            values: w(input.values) as never,
          })
        ).values,
      ),
  },
  accountAcademies: {
    service: "tenancy",
    endpoint: "GET /account/academies",
    impl: (c) => async () => wire((await c.enc.tenancy.accountAcademies()).academies),
  },
  businessEntities: {
    service: "tenancy",
    endpoint: "GET /account/entities",
    impl: (c) => async () => wire((await c.enc.tenancy.businessEntities()).entities),
  },
  createBusinessEntity: {
    service: "tenancy",
    endpoint: "POST /account/entities",
    impl: (c) => (input) => wire(c.enc.tenancy.createBusinessEntity({ ...input })),
  },
  updateBusinessEntity: {
    service: "tenancy",
    endpoint: "PATCH /account/entities/:id",
    impl: (c) => (input) =>
      wire(
        c.enc.tenancy.updateBusinessEntity(input.id, {
          idempotencyKey: input.idempotencyKey,
          patch: input.patch as Parameters<Client["tenancy"]["updateBusinessEntity"]>[1]["patch"],
        }),
      ),
  },
  setBusinessEntityStatus: {
    service: "tenancy",
    endpoint: "PUT /account/entities/:id/status",
    impl: (c) => (input) =>
      wire(
        c.enc.tenancy.setBusinessEntityStatus(input.id, {
          idempotencyKey: input.idempotencyKey,
          status: input.status,
        }),
      ),
  },

  // --- audit (services/audit) -------------------------------------------------------------
  auditLog: {
    service: "audit",
    endpoint: "GET /audit/log",
    impl:
      (c) =>
      (filter = {}) =>
        wire(
          c.enc.audit.auditLog({
            ...filter,
            cursor: orUndefined(filter.cursor),
            limit:
              filter.limit === undefined ? undefined : Math.min(100, Math.max(1, filter.limit)),
          }),
        ),
  },
  recordHistory: {
    service: "audit",
    endpoint: "GET /audit/history/:targetType/:targetId",
    impl: (c) => (targetType, targetId) => wire(c.enc.audit.recordHistory(targetType, targetId)),
  },
  revealAuditEvent: {
    service: "audit",
    endpoint: "POST /audit/reveal",
    impl: (c) => (input) =>
      wire(
        c.enc.audit.revealAuditEvent({
          eventId: input.eventId,
          reason: input.reason,
          idempotencyKey: input.idempotencyKey,
        }),
      ),
  },
  verifyAuditChain: {
    service: "audit",
    endpoint: "POST /audit/verify",
    impl: (c) => () => wire(c.enc.audit.verifyAuditChain()),
  },

  // --- product services (be-people / be-ops / be-money / …) -----------------------------
  // Same name on both sides, the contract's input fits the endpoint's params, and the
  // contract's result fits the wire (`routes.fit.ts` pins the last part at typecheck).
  addFacilityBlock: {
    service: "facilities",
    endpoint: "POST /facilities/blocks",
    impl: (c) => (i) => wire(c.enc.facilities.addFacilityBlock(w(i))),
  },
  bookFacility: {
    service: "facilities",
    endpoint: "POST /facilities/book",
    impl: (c) => (i) => wire(c.enc.facilities.bookFacility(w(i))),
  },
  cancelSession: {
    service: "scheduling",
    endpoint: "POST /schedule/cancel",
    impl: (c) => (i) => wire(c.enc.scheduling.cancelSession(w(i))),
  },
  createCalendarFeed: {
    service: "scheduling",
    endpoint: "POST /calendar/feeds",
    impl: (c) => (i) => wire(c.enc.scheduling.createCalendarFeed(w(i))),
  },
  createCase: {
    service: "commerce",
    endpoint: "POST /commerce/admin/cases",
    impl: (c) => (i) => wire(c.enc.commerce.createCase(w(i))),
  },
  createFacilityBooking: {
    service: "facilities",
    endpoint: "POST /facilities/bookings",
    impl: (c) => (i) => wire(c.enc.facilities.createFacilityBooking(w(i))),
  },
  createLead: {
    service: "people",
    endpoint: "POST /people/leads",
    impl: (c) => (i) => wire(c.enc.people.createLead(w(i))),
  },
  createPaymentPlan: {
    service: "commerce",
    endpoint: "POST /commerce/admin/payment-plans",
    impl: (c) => (i) => wire(c.enc.commerce.createPaymentPlan(w(i))),
  },
  enrollAthlete: {
    service: "people",
    endpoint: "POST /people/enrollments",
    impl: (c) => (i) => wire(c.enc.people.enrollAthlete(w(i))),
  },
  facilityDay: {
    service: "facilities",
    endpoint: "GET /facilities/day",
    impl: (c) => (i) => wire(c.enc.facilities.facilityDay(w(i))),
  },
  facilityUtilisation: {
    service: "facilities",
    endpoint: "GET /facilities/utilisation",
    impl: (c) => (i) => wire(c.enc.facilities.facilityUtilisation(w(i))),
  },
  importAthletes: {
    service: "people",
    endpoint: "POST /people/athletes/import",
    impl: (c) => (i) => wire(c.enc.people.importAthletes(w(i))),
  },
  issueRefund: {
    service: "commerce",
    endpoint: "POST /commerce/admin/refunds",
    impl: (c) => (i) => wire(c.enc.commerce.issueRefund(w(i))),
  },
  joinWaitlist: {
    service: "people",
    endpoint: "POST /people/waitlist",
    impl: (c) => (i) => wire(c.enc.people.joinWaitlist(w(i))),
  },
  openCase: {
    service: "commerce",
    endpoint: "POST /commerce/cases",
    impl: (c) => (i) => wire(c.enc.commerce.openCase(w(i))),
  },
  paymentQuote: {
    service: "commerce",
    endpoint: "GET /commerce/payment-quote",
    impl: (c) => (i) => wire(c.enc.commerce.paymentQuote(w(i))),
  },
  previewFacilityBooking: {
    service: "facilities",
    endpoint: "POST /facilities/bookings/preview",
    impl: (c) => (i) => wire(c.enc.facilities.previewFacilityBooking(w(i))),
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
  requestTransfer: {
    service: "people",
    endpoint: "POST /people/transfers",
    impl: (c) => (i) => wire(c.enc.people.requestTransfer(w(i))),
  },
  runWaitlist: {
    service: "people",
    endpoint: "POST /people/waitlist/run",
    impl: (c) => (i) => wire(c.enc.people.runWaitlist(w(i))),
  },
  saveVendor: {
    service: "finance",
    endpoint: "POST /finance/vendors",
    impl: (c) => (i) => wire(c.enc.finance.saveVendor(w(i))),
  },
  submitRegistration: {
    service: "people",
    endpoint: "POST /people/registrations",
    impl: (c) => (i) => wire(c.enc.people.submitRegistration(w(i))),
  },
  zatcaPreview: {
    service: "commerce",
    endpoint: "GET /commerce/admin/zatca/preview",
    impl: (c) => (i) => wire(c.enc.commerce.zatcaPreview(w(i))),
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
  addDocument: {
    service: "people",
    endpoint: "POST /people/athletes/:athleteId/documents",
    impl: (c) => (i) => wire(c.enc.people.addDocument(i.athleteId, w(i))),
  },
  addPaymentMethod: {
    service: "commerce",
    endpoint: "POST /commerce/payment-methods",
    impl: (c) => (i) => wire(c.enc.commerce.addPaymentMethod({ ...w(i), provider: "stripe" })),
  },
  adminWallet: {
    service: "commerce",
    endpoint: "GET /commerce/admin/wallets/:payerUserId",
    impl: (c) => (i) => wire(c.enc.commerce.adminWallet(i, {})),
  },
  advanceReturns: {
    service: "commerce",
    endpoint: "POST /commerce/admin/returns/advance",
    impl: (c) => (i) => wire(c.enc.commerce.advanceReturns(w(i))),
  },
  bookTrial: {
    service: "people",
    endpoint: "POST /people/leads/:id/trial",
    impl: (c) => (i) => wire(c.enc.people.bookTrial(i.leadId, w(i))),
  },
  bookableFacilities: {
    service: "facilities",
    endpoint: "GET /facilities/bookable",
    impl: (c) => () => wire(c.enc.facilities.bookableFacilities()),
  },
  bulkUpdateAthletes: {
    service: "people",
    endpoint: "POST /people/athletes/bulk",
    impl: (c) => (i) => wire(c.enc.people.bulkUpdateAthletes(w(i))),
  },
  calendarFeeds: {
    service: "scheduling",
    endpoint: "GET /calendar/feeds",
    impl: (c) => () => wire(c.enc.scheduling.calendarFeeds()),
  },
  cancelFacilityBooking: {
    service: "facilities",
    endpoint: "PUT /facilities/bookings/:bookingId/cancel",
    impl: (c) => (i) => wire(c.enc.facilities.cancelFacilityBooking(i.bookingId, w(i))),
  },
  cancelMyFacilityBooking: {
    service: "facilities",
    endpoint: "PUT /facilities/my-bookings/:bookingId/cancel",
    impl: (c) => (i) => wire(c.enc.facilities.cancelMyFacilityBooking(i.bookingId, w(i))),
  },
  cancelPaymentPlans: {
    service: "commerce",
    endpoint: "POST /commerce/admin/payment-plans/cancel",
    impl: (c) => (i) => wire(c.enc.commerce.cancelPaymentPlans(w(i))),
  },
  chaseRsvps: {
    service: "scheduling",
    endpoint: "POST /events/:id/chase",
    impl: (c) => (i) => wire(c.enc.scheduling.chaseRsvps(i.eventId, w(i))),
  },
  completeTransfer: {
    service: "people",
    endpoint: "PUT /people/transfers/:transferId/complete",
    impl: (c) => (i) => wire(c.enc.people.completeTransfer(i.transferId, w(i))),
  },
  createSessions: {
    service: "scheduling",
    endpoint: "POST /schedule/sessions",
    impl: (c) => (i) => wire(c.enc.scheduling.createSessions(w(i))),
  },
  decideExpenses: {
    service: "finance",
    endpoint: "POST /finance/expenses/decide",
    impl: (c) => (i) => wire(c.enc.finance.decideExpenses({ ...w(i), ids: [...i.expenseIds] })),
  },
  decideRefunds: {
    service: "commerce",
    endpoint: "POST /commerce/admin/refunds/decide",
    impl: (c) => (i) => wire(c.enc.commerce.decideRefunds(w(i))),
  },
  decideRegistration: {
    service: "people",
    endpoint: "PUT /people/registrations/:id/decision",
    impl: (c) => (i) => wire(c.enc.people.decideRegistration(i.registrationId, w(i))),
  },
  decideTransfer: {
    service: "people",
    endpoint: "PUT /people/transfers/:transferId/decision",
    impl: (c) => (i) => wire(c.enc.people.decideTransfer(i.transferId, w(i))),
  },
  endEnrollment: {
    service: "people",
    endpoint: "PUT /people/enrollments/:enrollmentId/end",
    impl: (c) => (i) => wire(c.enc.people.endEnrollment(i.enrollmentId, w(i))),
  },
  extendOffer: {
    service: "people",
    endpoint: "PUT /people/offers/:offerId/extend",
    impl: (c) => (i) => wire(c.enc.people.extendOffer(i.offerId, w(i))),
  },
  family: {
    service: "people",
    endpoint: "GET /people/family",
    impl: (c) => () => wire(c.enc.people.family()),
  },
  familyEnrollment: {
    service: "people",
    endpoint: "GET /people/family/enrollment",
    impl: (c) => () => wire(c.enc.people.familyEnrollment()),
  },
  logLeadActivity: {
    service: "people",
    endpoint: "POST /people/leads/:id/activities",
    impl: (c) => (i) => wire(c.enc.people.logLeadActivity(i.leadId, w(i))),
  },
  messageLeads: {
    service: "people",
    endpoint: "POST /people/leads/message",
    impl: (c) => (i) => wire(c.enc.people.messageLeads(w(i))),
  },
  moveLead: {
    service: "people",
    endpoint: "PUT /people/leads/:id/stage",
    impl: (c) => (i) => wire(c.enc.people.moveLead(i.leadId, w(i))),
  },
  moveSession: {
    service: "scheduling",
    endpoint: "POST /schedule/move",
    impl: (c) => (i) => wire(c.enc.scheduling.moveSession(w(i))),
  },
  payExpenses: {
    service: "finance",
    endpoint: "POST /finance/expenses/pay",
    impl: (c) => (i) => wire(c.enc.finance.payExpenses({ ...w(i), ids: [...i.expenseIds] })),
  },
  previewSessionDraft: {
    service: "scheduling",
    endpoint: "POST /schedule/sessions/preview",
    impl: (c) => (i) => wire(c.enc.scheduling.previewSessionDraft(w(i))),
  },
  previewSessionMove: {
    service: "scheduling",
    endpoint: "POST /schedule/move/preview",
    impl: (c) => (i) => wire(c.enc.scheduling.previewSessionMove(w(i))),
  },
  recordTrial: {
    service: "people",
    endpoint: "PUT /people/trial-bookings/:bookingId",
    impl: (c) => (i) => wire(c.enc.people.recordTrial(i.bookingId, w(i))),
  },
  registrationOptions: {
    service: "people",
    endpoint: "GET /people/registration-options",
    impl: (c) => () => wire(c.enc.people.registrationOptions()),
  },
  rejectDocument: {
    service: "people",
    endpoint: "PUT /people/documents/:documentId/reject",
    impl: (c) => (i) => wire(c.enc.people.rejectDocument(i.documentId, w(i))),
  },
  removeFacilityBlock: {
    service: "facilities",
    endpoint: "PUT /facilities/blocks/:blockId/remove",
    impl: (c) => (i) => wire(c.enc.facilities.removeFacilityBlock(i.blockId, w(i))),
  },
  removeFromWaitlist: {
    service: "people",
    endpoint: "PUT /people/waitlist/:entryId/remove",
    impl: (c) => (i) => wire(c.enc.people.removeFromWaitlist(i.entryId, w(i))),
  },
  removeGuardianLink: {
    service: "people",
    endpoint: "DELETE /people/athletes/:athleteId/guardians/:userId",
    impl: (c) => (i) => wire(c.enc.people.removeGuardianLink(i.athleteId, i.userId, w(i))),
  },
  replyToCase: {
    service: "commerce",
    endpoint: "POST /commerce/cases/:id/reply",
    impl: (c) => (i) => wire(c.enc.commerce.replyToCase(i.caseId, w(i))),
  },
  respondOffer: {
    service: "people",
    endpoint: "PUT /people/offers/:offerId/respond",
    impl: (c) => (i) => wire(c.enc.people.respondOffer(i.offerId, w(i))),
  },
  revokeCalendarFeed: {
    service: "scheduling",
    endpoint: "PUT /calendar/feeds/:id/revoke",
    impl: (c) => (i) => wire(c.enc.scheduling.revokeCalendarFeed(i.feedId)),
  },
  sendOffer: {
    service: "people",
    endpoint: "POST /people/waitlist/:entryId/offer",
    impl: (c) => (i) => wire(c.enc.people.sendOffer(i.entryId, w(i))),
  },
  setAthleteStatus: {
    service: "people",
    endpoint: "PUT /people/athletes/:id/status",
    impl: (c) => (i) => wire(c.enc.people.setAthleteStatus(i.athleteId, w(i))),
  },
  setConsents: {
    service: "people",
    endpoint: "PUT /people/athletes/:athleteId/consents",
    impl: (c) => (i) => wire(c.enc.people.setConsents(i.athleteId, w(i))),
  },
  setDiscountsActive: {
    service: "commerce",
    endpoint: "PUT /commerce/admin/discounts/active",
    impl: (c) => (i) => wire(c.enc.commerce.setDiscountsActive(w(i))),
  },
  setGuardianPreferences: {
    service: "people",
    endpoint: "PUT /people/athletes/:athleteId/preferences",
    impl: (c) => (i) => wire(c.enc.people.setGuardianPreferences(i.athleteId, w(i))),
  },
  submitDisputeEvidence: {
    service: "commerce",
    endpoint: "POST /commerce/admin/disputes/:id/submit",
    impl: (c) => (i) => wire(c.enc.commerce.submitDisputeEvidence(i.disputeId, w(i))),
  },
  transitionOrders: {
    service: "commerce",
    endpoint: "POST /commerce/admin/orders/transition",
    impl: (c) => (i) => wire(c.enc.commerce.transitionOrders(w(i))),
  },
  updateAthlete: {
    service: "people",
    endpoint: "PATCH /people/athletes/:id",
    impl: (c) => (i) => wire(c.enc.people.updateAthlete(i.athleteId, w(i))),
  },
  updateCase: {
    service: "commerce",
    endpoint: "PATCH /commerce/admin/cases/:id",
    impl: (c) => (i) => wire(c.enc.commerce.updateCase(i.caseId, w(i))),
  },
  updateDocument: {
    service: "people",
    endpoint: "PATCH /people/documents/:documentId",
    impl: (c) => (i) => wire(c.enc.people.updateDocument(i.documentId, w(i))),
  },
  updateFacility: {
    service: "facilities",
    endpoint: "PATCH /facilities/:resourceId",
    impl: (c) => (i) => wire(c.enc.facilities.updateFacility(i.resourceId, w(i))),
  },
  updateLead: {
    service: "people",
    endpoint: "PATCH /people/leads/:id",
    impl: (c) => (i) => wire(c.enc.people.updateLead(i.leadId, w(i))),
  },
  upsertDiscount: {
    service: "commerce",
    endpoint: "POST /commerce/admin/discounts",
    impl: (c) => (i) => wire(c.enc.commerce.upsertDiscount(w(i))),
  },
  upsertGuardianLink: {
    service: "people",
    endpoint: "PUT /people/athletes/:athleteId/guardians",
    impl: (c) => (i) => wire(c.enc.people.upsertGuardianLink(i.athleteId, w(i))),
  },
  verifyDocument: {
    service: "people",
    endpoint: "PUT /people/documents/:documentId/verify",
    impl: (c) => (i) => wire(c.enc.people.verifyDocument(i.documentId, w(i))),
  },
  wallet: {
    service: "commerce",
    endpoint: "GET /commerce/wallet",
    impl: (c) => () => wire(c.enc.commerce.wallet({})),
  },
  withdrawOffer: {
    service: "people",
    endpoint: "PUT /people/offers/:offerId/withdraw",
    impl: (c) => (i) => wire(c.enc.people.withdrawOffer(i.offerId, w(i))),
  },
};
