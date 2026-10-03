import type { Me } from "@academorix/domain";

import type { AcademorixClient, AdminAthleteQuery, AthleteDetail, EventDetail } from "../client";
import { ApiError } from "../errors";
import type Client from "../generated/encore-client";
import { newIdempotencyKey } from "../idempotency";
import type { ShareSnapshot } from "../shares";
import type { SignupOutboxEntry } from "../signup";
import type { TenancySnapshot } from "../tenancy";
import { clampLimit, collectAll, MAX_PAGE_SIZE } from "./pagination";
import { ASSISTANT_ROUTES } from "./routes-assistant";
import { CALENDAR_ROUTES } from "./routes-calendar";
import { COMPETITION_ROUTES } from "./routes-competition";
import { MEDICAL_ROUTES } from "./routes-medical";
import { MONEY_ROUTES } from "./routes-money";
import { OPS_ROUTES } from "./routes-ops";
import { PERSON_REGISTRY_ROUTES } from "./routes-person-registry";
import { STRUCTURE_ROUTES } from "./routes-structure";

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
  /** The current time in ms. Wall clock in the apps; the contract test pins it to the recording. */
  now(): number;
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
 * Services whose contract reads AND writes are mapped, so they are coherent over http.
 * The rest are mapped (`ready` in the coverage report) but stay on the fixture until their
 * read models land: pass `services: "all"` (or a list) to try them.
 *
 * people / scheduling / attendance joined on 2026-09-29 (the most-used flows: athletes,
 * households, CRM reads, sessions, RSVPs, registers). Still on the fixture inside them:
 * `family` (needs commerce memberships with plans), `myTeams` / `team` (need a team read with
 * the full `Team`), `submitPublicRegistration` (tenant in the path) — see TASKS.md.
 */
export const DEFAULT_HTTP_SERVICES: readonly string[] = [
  "tenancy",
  "identity",
  "audit",
  "people",
  "scheduling",
  "attendance",
  // Goals only (2026-09-29): every goal read and write is mapped; development's other methods
  // (tests, pathways, scouting, awards, the card) have no route yet and stay on the fixture.
  "development",
  // Grants (Settings → Users & access): list / give / change / revoke are all mapped.
  "iam",
  // Operations (BE-2, 2026-09-30): inbox, preferences, push devices, academy defaults,
  // announcements (feed, audience, send / schedule) and the delivery log — every method mapped.
  "notifications",
  // Safety core: pickup people + codes, gate verify / release, the pickup log, incidents +
  // sign-off + RTP, ratio / pickup / autonomy policies, consents + access log, emergency
  // broadcast + roll call. Safeguarding cases and credentials stay on the fixture (hidden).
  "safety",
  // Medical: status counts + clearance status only (`medicalRoster`, `teamMedicalStatus`).
  "medical",
  // Documents: the review queue (reject), file slots over signed URLs (files), templates,
  // e-signature. Add / edit / verify stay people's (already on).
  "documents",
  // Facilities (BE-2 afternoon): list + settings + subdivide + bookings / day / utilisation,
  // and the app's availability, bookings and my bookings — every method mapped.
  "facilities",
  // Money (BE-1, 2026-09-30): invoices (list, issue, void, remind, transfer / cash payments),
  // memberships (board + desk changes, payer actions), the family home's billing half, wallet
  // and saved cards (Stripe SetupIntent), orders, refunds, returns, discounts. Disputes, cases,
  // payment plans and ZATCA are "commerce-ops" (hidden in the pilot, still on the fixture).
  "commerce",
];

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

  // --- self-serve sign-up (identity/signup.ts, tenancy/signup.ts) + the academy's plan ------
  registerAccount: {
    service: "identity",
    endpoint: "POST /signup/account",
    impl: (c) => (input) => wire(c.enc.identity.registerAccount(input)),
  },
  resendVerification: {
    service: "identity",
    endpoint: "POST /signup/resend",
    impl: (c) => (input) => wire(c.enc.identity.resendVerification(input)),
  },
  signupOutbox: {
    service: "identity",
    endpoint: "GET /dev/signup-outbox",
    impl: (c) => async (email) =>
      (await wire<{ entry: SignupOutboxEntry | null }>(c.enc.identity.signupOutbox({ email })))
        .entry,
  },
  verifyAccount: {
    service: "identity",
    endpoint: "(Better Auth's own verify link)",
    // Over http the emailed link is Better Auth's: it verifies, signs the browser in and
    // redirects to the callbackURL. There is nothing to complete from the page.
    impl: () => async () => {
      throw new ApiError("failed_precondition", "Open the link from your email to continue");
    },
  },
  workspaceSlugAvailability: {
    service: "tenancy",
    endpoint: "GET /signup/slug-availability",
    impl: (c) => (slug) => wire(c.enc.tenancy.workspaceSlugAvailability({ slug })),
  },
  createAcademy: {
    service: "tenancy",
    endpoint: "POST /signup/academy",
    impl: (c) => (input) =>
      wire(
        c.enc.tenancy.createAcademy({
          idempotencyKey: input.idempotencyKey,
          name: input.name,
          sports: [...input.sports],
          country: input.country,
          language: input.language,
          slug: input.slug,
          plan: input.plan,
        }),
      ),
  },
  academyPlan: {
    service: "tenancy",
    endpoint: "GET /tenancy/plan",
    impl: (c) => () => wire(c.enc.tenancy.academyPlan()),
  },
  // --- access grants (services/iam/api.ts) — Settings → Users & access ------------------
  accessGrants: {
    service: "iam",
    endpoint: "GET /iam/grants",
    impl:
      (c) =>
      async (q = {}) =>
        wire(
          await collectAll((cursor) =>
            c.enc.iam.listGrants({
              ...(q.subjectUserId ? { subjectUserId: q.subjectUserId } : {}),
              ...(q.includeRevoked ? { includeRevoked: true } : {}),
              cursor,
              limit: MAX_PAGE_SIZE,
            }),
          ),
        ),
  },
  giveAccessGrant: {
    service: "iam",
    endpoint: "POST /iam/grants",
    impl: (c) => (input) => wire(c.enc.iam.createGrant(w({ ...input }))),
  },
  changeAccessGrant: {
    service: "iam",
    endpoint: "PATCH /iam/grants/:id",
    impl: (c) => (input) => {
      const { id, ...rest } = input;
      return wire(c.enc.iam.updateGrant(id, w(rest)));
    },
  },
  revokeAccessGrant: {
    service: "iam",
    endpoint: "PUT /iam/grants/:id/revoke",
    impl: (c) => (id) => wire(c.enc.iam.revokeGrant(id)),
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
  joinWaitlist: {
    service: "people",
    endpoint: "POST /people/waitlist",
    impl: (c) => (i) => wire(c.enc.people.joinWaitlist(w(i))),
  },
  previewFacilityBooking: {
    service: "facilities",
    endpoint: "POST /facilities/bookings/preview",
    impl: (c) => (i) => wire(c.enc.facilities.previewFacilityBooking(w(i))),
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
  addDocument: {
    service: "people",
    endpoint: "POST /people/athletes/:athleteId/documents",
    impl: (c) => (i) => wire(c.enc.people.addDocument(i.athleteId, w(i))),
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
  setGuardianPreferences: {
    service: "people",
    endpoint: "PUT /people/athletes/:athleteId/preferences",
    impl: (c) => (i) => wire(c.enc.people.setGuardianPreferences(i.athleteId, w(i))),
  },
  updateAthlete: {
    service: "people",
    endpoint: "PATCH /people/athletes/:id",
    impl: (c) => (i) => wire(c.enc.people.updateAthlete(i.athleteId, w(i))),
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
  withdrawOffer: {
    service: "people",
    endpoint: "PUT /people/offers/:offerId/withdraw",
    impl: (c) => (i) => wire(c.enc.people.withdrawOffer(i.offerId, w(i))),
  },

  // --- the most-used flows: session, athletes, households, schedule, attendance -------------
  // (agent-be-http, 2026-09-29). `contract.test.ts` runs each against the fixture and pins the
  // response shape; `routes.fit.ts` → `ROUTE_SERVES` pins the wire at typecheck.

  me: {
    service: "identity",
    endpoint: "GET /identity/me",
    impl: (c) => async () => {
      let m = await c.enc.identity.me();
      // A fresh session has no academy yet: enter the first membership, as the fixture's
      // sign-in does (the console / mobile switchers change it later).
      if (!m.activeTenantId && m.memberships.length) {
        const s = await wire<TenancySnapshot>(
          c.enc.identity.switchTenant({
            idempotencyKey: newIdempotencyKey(),
            tenantId: m.memberships[0]!.tenant.id,
          }),
        );
        c.tenancyChanged(s);
        m = await c.enc.identity.me();
      }
      if (!m.activeTenantId)
        throw new ApiError("permission_denied", "This account isn't a member of any academy");
      return wire<Me>(m);
    },
  },

  adminAthletePage: {
    service: "people",
    endpoint: "GET /people/athletes",
    impl:
      (c) =>
      (q = {}) =>
        wire(c.enc.people.listAthletes({ ...athleteQuery(q), limit: clampLimit(q.limit) })),
  },
  adminAthletes: {
    service: "people",
    endpoint: "GET /people/athletes (every page)",
    impl:
      (c) =>
      async (q = {}) =>
        wire(
          await collectAll((cursor) =>
            c.enc.people.listAthletes({ ...athleteQuery(q), cursor, limit: MAX_PAGE_SIZE }),
          ),
        ),
  },
  adminAthlete: {
    service: "people",
    endpoint: "GET /people/athletes/:id",
    impl: (c) => (id) => wire(c.enc.people.getAthlete(id)),
  },
  athleteTimeline: {
    service: "people",
    endpoint: "GET /people/athletes/:id/timeline",
    impl: (c) => async (id) => wire((await c.enc.people.athleteTimeline(id)).entries),
  },
  athlete: {
    service: "people",
    endpoint: "GET /people/athletes/:id/profile (+ attendance)",
    impl: (c) => async (id) => {
      const { viewer, ...profile } = await c.enc.people.athleteProfile(id);
      const staffish = viewer === "coach" || viewer === "staff";
      const [rate, recent] = await Promise.all([
        c.enc.attendance
          .athleteAttendance(id, {})
          .then((r) => r.rate)
          .catch(() => null),
        recentSessions(
          c,
          id,
          profile.enrollments.map((e) => e.teamId),
          staffish,
        ).catch(() => []),
      ]);
      return wire<AthleteDetail>({
        ...profile,
        attendanceRate: rate,
        recent,
        canEditAttributes: viewer === "coach",
      });
    },
  },
  createAthlete: {
    service: "people",
    endpoint: "POST /people/athletes",
    impl: (c) => (i) => wire(c.enc.people.createAthlete(w(i) as never)),
  },
  adminTransfers: {
    service: "people",
    endpoint: "GET /people/transfers",
    impl:
      (c) =>
      async (q = {}) =>
        wire((await c.enc.people.listTransfers({ ...q })).transfers),
  },
  adminEligibilityPreview: {
    service: "people",
    endpoint: "POST /people/eligibility-preview",
    impl: (c) => (q) => wire(c.enc.people.eligibilityPreview(w(q))),
  },
  adminTransferPreview: {
    service: "people",
    endpoint: "GET /people/transfer-preview",
    impl: (c) => (q) => wire(c.enc.people.transferPreview({ ...q })),
  },
  // Commerce's price list, switched with people: the athlete create flow offers these plans
  // and sends the chosen id back through `createAthlete` (fixture plan ids would not resolve).
  adminPlans: {
    service: "people",
    endpoint: "GET /commerce/plans",
    impl: (c) => async () => wire((await c.enc.commerce.membershipPlans()).plans),
  },
  adminLeads: {
    service: "people",
    endpoint: "GET /people/leads",
    impl:
      (c) =>
      (q = {}) =>
        wire(c.enc.people.leadBoard({ ...q })),
  },
  adminLead: {
    service: "people",
    endpoint: "GET /people/leads/:id",
    impl: (c) => (id) => wire(c.enc.people.getLead(id)),
  },
  adminRegistrations: {
    service: "people",
    endpoint: "GET /people/registrations",
    impl:
      (c) =>
      async (q = {}) =>
        wire((await c.enc.people.listRegistrations({ ...q })).registrations),
  },
  adminRegistration: {
    service: "people",
    endpoint: "GET /people/registrations/:id",
    impl: (c) => (id) => wire(c.enc.people.getRegistration(id)),
  },
  adminWaitlist: {
    service: "people",
    endpoint: "GET /people/waitlist",
    impl:
      (c) =>
      (q = {}) =>
        wire(c.enc.people.waitlistBoard({ ...q })),
  },
  adminOffers: {
    service: "people",
    endpoint: "GET /people/offers",
    impl:
      (c) =>
      async (q = {}) =>
        wire((await c.enc.people.listOffers({ ...q })).offers),
  },
  trialSessions: {
    service: "people",
    endpoint: "GET /people/trial-sessions",
    impl: (c) => async () => wire((await c.enc.people.trialSessions()).sessions),
  },
  adminHouseholds: {
    service: "people",
    endpoint: "GET /people/households",
    impl:
      (c) =>
      (q = {}) =>
        wire(
          c.enc.people.households({
            ...q,
            owing: q.owing || undefined,
            missingConsents: q.missingConsents || undefined,
            limit: clampLimit(q.limit),
          }),
        ),
  },
  events: {
    service: "scheduling",
    endpoint: "GET /events",
    impl: (c) => async (q) =>
      wire(
        (
          await c.enc.scheduling.events({
            from: q.from,
            to: q.to,
            view: q.view,
            ...(q.teamId ? { teamId: q.teamId } : {}),
            ...(q.athleteId ? { athleteId: q.athleteId } : {}),
          })
        ).items,
      ),
  },
  adminEvents: {
    service: "scheduling",
    endpoint: "GET /events?view=coach",
    impl: (c) => async (q) =>
      wire(
        (
          await c.enc.scheduling.events({
            from: q.from,
            to: q.to,
            view: "coach",
            ...(q.teamId ? { teamId: q.teamId } : {}),
            ...(q.kind ? { kind: q.kind } : {}),
          })
        ).items,
      ),
  },
  coachToday: {
    service: "scheduling",
    endpoint: "GET /events?view=coach (+ registers)",
    impl: (c) => async () => {
      const now = new Date(c.now());
      const start = new Date(now);
      start.setHours(0, 0, 0, 0);
      const end = new Date(start.getTime() + DAY_MS);
      const { items } = await c.enc.scheduling.events({
        from: new Date(now.getTime() - 7 * DAY_MS).toISOString(),
        to: new Date(end.getTime() + 7 * DAY_MS).toISOString(),
        view: "coach",
      });
      const at = (s: (typeof items)[number]) => Date.parse(s.event.startsAt);
      const today = items.filter((s) => at(s) >= start.getTime() && at(s) < end.getTime());
      const upcoming = items.filter(
        (s) => at(s) >= end.getTime() && s.event.status === "scheduled",
      );
      // Started in the last 7 days and the register isn't submitted yet (attendance owns it).
      const started = items.filter((s) => s.event.status !== "cancelled" && at(s) <= now.getTime());
      const due = await Promise.all(
        started.map(async (s) => {
          const sheet = await c.enc.attendance.attendance(s.event.id).catch(() => null);
          return sheet && (sheet.state === "draft" || sheet.state === "rejected") ? s : null;
        }),
      );
      const pendingRsvps = [...today, ...upcoming]
        .filter((s) => s.event.status === "scheduled")
        .reduce((n, s) => n + s.rsvp.pending, 0);
      return wire({
        today,
        upcoming,
        attendanceDue: due.filter((s) => s !== null),
        pendingRsvps,
      });
    },
  },
  event: {
    service: "scheduling",
    endpoint: "GET /events/:id (+ attendance)",
    impl: (c) => async (id) => {
      const d = await c.enc.scheduling.event(id);
      // The register belongs to attendance; the detail shows it to those who manage the team,
      // and only once someone has saved it (the fixture's "no sheet yet" is null too).
      const sheet = d.canManage ? await c.enc.attendance.attendance(id).catch(() => null) : null;
      return wire<EventDetail>({ ...d, attendance: sheet && sheet.version > 0 ? sheet : null });
    },
  },
  respondRsvp: {
    service: "scheduling",
    endpoint: "POST /events/:id/rsvp",
    impl: (c) => (i) =>
      wire(
        c.enc.scheduling.respondRsvp(i.eventId, {
          idempotencyKey: i.idempotencyKey,
          athleteId: i.athleteId,
          status: i.status,
          ...(i.note !== undefined ? { note: i.note } : {}),
        }),
      ),
  },
  cancelEvent: {
    service: "scheduling",
    endpoint: "POST /schedule/cancel (+ GET /events/:id)",
    impl: (c) => async (i) => {
      await c.enc.scheduling.cancelSession({
        idempotencyKey: i.idempotencyKey,
        eventId: i.eventId,
        scope: "this",
        reason: i.reason,
      });
      return wire((await c.enc.scheduling.event(i.eventId)).event);
    },
  },
  scheduleBoard: {
    service: "scheduling",
    endpoint: "GET /schedule/board",
    impl: (c) => (q) => wire(c.enc.scheduling.scheduleBoard({ ...q })),
  },

  attendance: {
    service: "attendance",
    endpoint: "GET /attendance/:eventId",
    impl: (c) => (eventId) => wire(c.enc.attendance.attendance(eventId)),
  },
  saveAttendance: {
    service: "attendance",
    endpoint: "POST /attendance/:eventId",
    impl: (c) => (i) =>
      wire(
        c.enc.attendance.saveAttendance(i.eventId, {
          idempotencyKey: i.idempotencyKey,
          marks: w(i.marks),
          version: i.version,
          submit: i.submit,
        }),
      ),
  },

  // --- goals (services/development) — goals' reads and writes are all mapped --------------
  athleteGoals: {
    service: "development",
    endpoint: "GET /development/athletes/:athleteId/goals",
    impl: (c) => (athleteId) => wire(c.enc.development.athleteGoals(athleteId)),
  },
  goal: {
    service: "development",
    endpoint: "GET /development/goals/:goalId",
    impl: (c) => (goalId) => wire(c.enc.development.goal(goalId)),
  },
  goalOptions: {
    service: "development",
    endpoint: "GET /development/athletes/:athleteId/goal-options",
    impl: (c) => (athleteId) => wire(c.enc.development.goalOptions(athleteId)),
  },
  teamGoals: {
    service: "development",
    endpoint: "GET /development/goals-overview",
    impl: (c) => (q) => wire(c.enc.development.teamGoals({ teamId: orUndefined(q?.teamId) })),
  },
  createGoal: {
    service: "development",
    endpoint: "POST /development/goals",
    impl: (c) => (i) => wire(c.enc.development.createGoal(w(i))),
  },
  decideGoal: {
    service: "development",
    endpoint: "PUT /development/goals/:goalId/decision",
    impl: (c) => (i) => wire(c.enc.development.decideGoal(i.goalId, w(i))),
  },
  checkInGoal: {
    service: "development",
    endpoint: "POST /development/goals/:goalId/check-ins",
    impl: (c) => (i) => wire(c.enc.development.checkInGoal(i.goalId, w(i))),
  },
  cheerGoal: {
    service: "development",
    endpoint: "POST /development/goals/:goalId/cheers",
    impl: (c) => (i) => wire(c.enc.development.cheerGoal(i.goalId, w(i))),
  },
  confirmMilestone: {
    service: "development",
    endpoint: "PUT /development/goals/:goalId/confirm",
    impl: (c) => (i) => wire(c.enc.development.confirmMilestone(i.goalId, w(i))),
  },
  extendGoal: {
    service: "development",
    endpoint: "PUT /development/goals/:goalId/extend",
    impl: (c) => (i) => wire(c.enc.development.extendGoal(i.goalId, w(i))),
  },
  dropGoal: {
    service: "development",
    endpoint: "PUT /development/goals/:goalId/drop",
    impl: (c) => (i) => wire(c.enc.development.dropGoal(i.goalId, w(i))),
  },
  goalSettings: {
    service: "development",
    endpoint: "GET /development/settings/goals",
    impl: (c) => () => wire(c.enc.development.goalSettings()),
  },
  saveGoalSettings: {
    service: "development",
    endpoint: "PUT /development/settings/goals",
    impl: (c) => (i) => wire(c.enc.development.saveGoalSettings(w(i))),
  },

  // --- share links (services/development) — their own switch, "shares": a card / award
  // share names a record the fixture still serves (awards, the card), so they go over http
  // with those reads, not with goals. `publicShare` needs no session (the landing reads it).
  createShareLink: {
    service: "shares",
    endpoint: "POST /development/shares",
    impl: (c) => (i) => wire(c.enc.development.createShareLink(w(i))),
  },
  revokeShareLink: {
    service: "shares",
    endpoint: "PUT /development/shares/:token/revoke",
    impl: (c) => (i) =>
      wire(c.enc.development.revokeShareLink(i.token, { idempotencyKey: i.idempotencyKey })),
  },
  publicShare: {
    service: "shares",
    endpoint: "GET /public/shares/:token",
    impl: (c) => async (token) =>
      (await wire<{ snapshot: ShareSnapshot | null }>(c.enc.development.publicShare(token)))
        .snapshot,
  },

  // --- remaining fixture methods that need endpoints -----------------------------------

  // Auth methods (these stay fixture - Better Auth handles them)
  signIn: {
    service: "identity",
    endpoint: "POST /auth/sign-in (Better Auth)",
    impl: () => async () => {
      throw new Error("Use Better Auth for sign-in");
    },
  },
  signOut: {
    service: "identity",
    endpoint: "POST /auth/sign-out (Better Auth)",
    impl: () => async () => {
      throw new Error("Use Better Auth for sign-out");
    },
  },
  setToken: {
    service: "identity",
    endpoint: "(internal session management)",
    impl: () => async () => {
      throw new Error("Internal method - not an HTTP endpoint");
    },
  },
  demoAccounts: {
    service: "identity",
    endpoint: "GET /auth/demo-accounts",
    impl: (c) => async () => {
      throw new Error("Demo accounts are fixture-only");
    },
  },

  // Tenant context (stays fixture - derived from session)
  tenantContext: {
    service: "tenancy",
    endpoint: "GET /tenancy/context",
    impl: (c) => async () => wire(c.enc.tenancy.context()),
  },

  // Commerce settings
  commerceSettings: {
    service: "commerce",
    endpoint: "GET /commerce/settings",
    impl: (c) => async () => {
      throw new Error("Commerce settings endpoint not yet implemented");
    },
  },
  updateCommerceSettings: {
    service: "commerce",
    endpoint: "PATCH /commerce/settings",
    impl: (c) => async (input) => {
      throw new Error("Update commerce settings endpoint not yet implemented");
    },
  },
  invoicingSettings: {
    service: "commerce",
    endpoint: "GET /commerce/settings/invoicing",
    impl: (c) => async () => {
      throw new Error("Invoicing settings endpoint not yet implemented");
    },
  },

  // Disputes and cases (M7+ features)
  adminDisputes: {
    service: "commerce",
    endpoint: "GET /commerce/admin/disputes",
    impl: (c) => async () => {
      throw new Error("Admin disputes endpoint not yet implemented");
    },
  },
  adminCases: {
    service: "commerce",
    endpoint: "GET /commerce/admin/cases",
    impl: (c) => async () => {
      throw new Error("Admin cases endpoint not yet implemented");
    },
  },
  myCases: {
    service: "commerce",
    endpoint: "GET /commerce/cases/my-cases",
    impl: (c) => async () => {
      throw new Error("My cases endpoint not yet implemented");
    },
  },
  adminAssignees: {
    service: "commerce",
    endpoint: "GET /commerce/admin/cases/assignees",
    impl: (c) => async () => {
      throw new Error("Admin assignees endpoint not yet implemented");
    },
  },
  assignCases: {
    service: "commerce",
    endpoint: "PUT /commerce/admin/cases/:caseId/assign",
    impl: (c) => async (input) => {
      throw new Error("Assign cases endpoint not yet implemented");
    },
  },
  myRole: {
    service: "iam",
    endpoint: "GET /iam/my-role",
    impl: (c) => async () => {
      throw new Error("My role endpoint not yet implemented");
    },
  },
  myRoles: {
    service: "iam",
    endpoint: "GET /iam/my-roles",
    impl: (c) => async () => {
      throw new Error("My roles endpoint not yet implemented");
    },
  },

  // Payment plans (M7+)
  adminPaymentPlans: {
    service: "commerce",
    endpoint: "GET /commerce/admin/payment-plans",
    impl: (c) => async () => {
      throw new Error("Admin payment plans endpoint not yet implemented");
    },
  },

  // Dunning (M7+)
  adminDunning: {
    service: "commerce",
    endpoint: "GET /commerce/admin/dunning",
    impl: (c) => async () => {
      throw new Error("Admin dunning endpoint not yet implemented");
    },
  },

  // Rollover (M3)
  adminRolloverPreview: {
    service: "structure",
    endpoint: "GET /admin/seasons/rollover/preview",
    impl: (c) => async (input) => {
      throw new Error("Admin rollover preview endpoint not yet implemented");
    },
  },
  rolloverSeason: {
    service: "structure",
    endpoint: "POST /admin/seasons/rollover",
    impl: (c) => async (input) => {
      throw new Error("Rollover season endpoint not yet implemented");
    },
  },
  upsertRegistrationWindow: {
    service: "structure",
    endpoint: "POST /admin/seasons/:seasonId/windows",
    impl: (c) => async (input) => {
      throw new Error("Upsert registration window endpoint not yet implemented");
    },
  },
  upsertAgeRule: {
    service: "structure",
    endpoint: "POST /admin/seasons/:seasonId/age-rules",
    impl: (c) => async (input) => {
      throw new Error("Upsert age rule endpoint not yet implemented");
    },
  },

  // Approvals workflow (M5+)
  approvals: {
    service: "people",
    endpoint: "GET /people/approvals",
    impl: (c) => async () => {
      throw new Error("Approvals endpoint not yet implemented");
    },
  },
  decideApprovals: {
    service: "people",
    endpoint: "POST /people/approvals/decide",
    impl: (c) => async (input) => {
      throw new Error("Decide approvals endpoint not yet implemented");
    },
  },

  // Owner snapshot (M8)
  ownerSnapshot: {
    service: "tenancy",
    endpoint: "GET /admin/owner-snapshot",
    impl: (c) => async () => {
      throw new Error("Owner snapshot endpoint not yet implemented");
    },
  },

  // Athletics
  athleteAttendance: {
    service: "attendance",
    endpoint: "GET /attendance/athlete/:athleteId",
    impl: (c) => async (athleteId: string) => {
      throw new Error("Athlete attendance endpoint not yet implemented");
    },
  },
  updateAttributes: {
    service: "people",
    endpoint: "PUT /people/enrollments/:enrollmentId/attributes",
    impl: (c) => async (input) => {
      throw new Error("Update attributes endpoint not yet implemented");
    },
  },
  attributeSuggestions: {
    service: "people",
    endpoint: "GET /people/attribute-suggestions",
    impl: (c) => async () => {
      throw new Error("Attribute suggestions endpoint not yet implemented");
    },
  },

  // Safeguarding (M6 - hidden until DSL arrives for real)
  safeguardingCase: {
    service: "safety",
    endpoint: "GET /safety/safeguarding/:caseId",
    impl: (c) => async (caseId: string) => {
      throw new Error("Safeguarding case endpoint not yet implemented");
    },
  },
  safeguardingCases: {
    service: "safety",
    endpoint: "GET /safety/safeguarding",
    impl: (c) => async () => {
      throw new Error("Safeguarding cases endpoint not yet implemented");
    },
  },
  updateSafeguardingCase: {
    service: "safety",
    endpoint: "PATCH /safety/safeguarding/:caseId",
    impl: (c) => async (input) => {
      throw new Error("Update safeguarding case endpoint not yet implemented");
    },
  },
  raiseConcern: {
    service: "safety",
    endpoint: "POST /safety/safeguarding",
    impl: (c) => async (input) => {
      throw new Error("Raise concern endpoint not yet implemented");
    },
  },
  resolutionCase: {
    service: "safety",
    endpoint: "GET /safety/resolution/:caseId",
    impl: (c) => async (caseId: string) => {
      throw new Error("Resolution case endpoint not yet implemented");
    },
  },
  saveWatchList: {
    service: "safety",
    endpoint: "PUT /safety/watchlist",
    impl: (c) => async (input) => {
      throw new Error("Save watchlist endpoint not yet implemented");
    },
  },
  setWatchListEntry: {
    service: "safety",
    endpoint: "PUT /safety/watchlist/:entryId",
    impl: (c) => async (input) => {
      throw new Error("Set watchlist entry endpoint not yet implemented");
    },
  },

  // Submit public registration (needs tenant in path)
  submitPublicRegistration: {
    service: "people",
    endpoint: "POST /public/:workspace/registrations",
    impl: (c) => async (input) => {
      throw new Error("Submit public registration endpoint not yet implemented");
    },
  },

  // Decide suggestion (M5+)
  decideSuggestion: {
    service: "development",
    endpoint: "PUT /development/suggestions/:suggestionId/decide",
    impl: (c) => async (input) => {
      throw new Error("Decide suggestion endpoint not yet implemented");
    },
  },

  // Archive records (M8)
  archiveRecords: {
    service: "tenancy",
    endpoint: "PUT /admin/archive/records",
    impl: (c) => async (input) => {
      throw new Error("Archive records endpoint not yet implemented");
    },
  },

  // ZATCA (M7+ - Saudi e-invoicing)
  updateZatcaProfile: {
    service: "commerce",
    endpoint: "PATCH /commerce/admin/zatca/profile",
    impl: (c) => async (input) => {
      throw new Error("Update ZATCA profile endpoint not yet implemented");
    },
  },

  // Operations (BE-2): notifications, safety, medical status, documents + files.
  ...OPS_ROUTES,
  // Structure, staff + invites, rosters, registers, the coach's teams (BE-2, afternoon).
  ...STRUCTURE_ROUTES,

  // Money (BE-1): invoices, payments, memberships, wallets, orders, refunds, returns, discounts.
  ...MONEY_ROUTES,

  // Competition: fixtures, matches, results, league tables.
  ...COMPETITION_ROUTES,

  // Medical: clearances, injuries, profiles (beyond safety routes).
  ...MEDICAL_ROUTES,

  // Calendar sync: Google/Outlook integration.
  ...CALENDAR_ROUTES,

  // Person registry: identity resolution, Academorix IDs.
  ...PERSON_REGISTRY_ROUTES,

  // Assistant: AI feature interest, waitlist.
  ...ASSISTANT_ROUTES,
};

const DAY_MS = 86_400_000;

/** The console list filters, as the endpoint's query (the cursor / limit are the caller's). */
function athleteQuery(q: AdminAthleteQuery) {
  return {
    ...(q.q ? { q: q.q } : {}),
    ...(q.teamId ? { teamId: q.teamId } : {}),
    ...(q.membership ? { membership: q.membership } : {}),
    ...(q.status ? { status: q.status } : {}),
    ...(q.sportKey ? { sportKey: q.sportKey } : {}),
    ...(q.branchScopeId ? { branchScopeId: q.branchScopeId } : {}),
    ...(q.eligibility ? { eligibility: q.eligibility } : {}),
    ...(q.documentAlert ? { documentAlert: q.documentAlert } : {}),
    ...(q.cursor ? { cursor: q.cursor } : {}),
  };
}

/**
 * The athlete screen's "recent" list: the last 8 finished sessions of the athlete's teams
 * (60 days), each with the athlete's mark when the caller may read the register.
 */
async function recentSessions(
  c: RouteContext,
  athleteId: string,
  teamIds: readonly string[],
  staff: boolean,
): Promise<AthleteDetail["recent"]> {
  const now = c.now();
  const range = {
    from: new Date(now - 60 * DAY_MS).toISOString(),
    to: new Date(now).toISOString(),
  };
  const lists = staff
    ? await Promise.all(
        [...new Set(teamIds)].map((teamId) =>
          c.enc.scheduling.events({ ...range, teamId, view: "coach" }).then((r) => r.items),
        ),
      )
    : [(await c.enc.scheduling.events({ ...range, athleteId, view: "family" })).items];
  const past = lists
    .flat()
    .filter((s) => s.event.status !== "cancelled" && Date.parse(s.event.endsAt) < now)
    .sort((a, b) => b.event.startsAt.localeCompare(a.event.startsAt))
    .slice(0, 8);
  return Promise.all(
    past.map(async (s) => {
      const sheet = staff ? await c.enc.attendance.attendance(s.event.id).catch(() => null) : null;
      const mark =
        sheet && sheet.version > 0 ? sheet.marks.find((m) => m.athleteId === athleteId) : undefined;
      return wire<AthleteDetail["recent"][number]>({ ...s, attendance: mark?.status ?? null });
    }),
  );
}
