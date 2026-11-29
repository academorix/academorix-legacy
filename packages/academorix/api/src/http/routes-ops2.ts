import type { AcademorixClient } from "../client";
import { ApiError, isApiError } from "../core/errors";
import type { HttpRoutes, RouteContext } from "./routes";

/*
 * OPS lane, round 2 (2026-10-03): contract methods an earlier session listed in routes.ts with a
 * placeholder impl. Each is served by a real endpoint now; spread into `HTTP_ROUTES`. Wire types
 * are pinned to the contract by `routes-ops2.fit.ts`; the `owner-ops2` contract scenario checks
 * the shapes against the recorded backend.
 *
 *   tenantContext            GET  /tenancy/tenant-context (tenant, regions, branches, seasons)
 *   commerceSettings / update GET | PATCH /commerce/admin/settings
 *   invoicingSettings        GET  /commerce/admin/invoicing (entities from tenancy, ZATCA here)
 *   updateZatcaProfile       PUT  /commerce/admin/zatca/profiles/:entityId, then the view again
 *   onboardZatca             POST /commerce/admin/zatca/onboarding/:entityId (OTP → CSID; the view)
 *   zatcaSubmissions         GET  /commerce/admin/zatca/submissions (clearance / reporting queue)
 *   zatcaSandboxCheck        POST /commerce/admin/zatca/sandbox/:entityId (non-prod only)
 *   approvals / decide       GET  /front-desk/approvals · POST /front-desk/approvals/decide
 *   ownerSnapshot            GET  /reports/snapshot
 *   updateAttributes         POST /development/cards/:enrollmentId/assessments (development is
 *                            the one writer of attributes) + the placement from people's roster
 *   attributeSuggestions     GET  /development/wearable-suggestions
 *   decideSuggestion         PUT  /development/suggestions/:id/decision (one queue, one rule)
 *   submitPublicRegistration POST /people/public/:tenantId/registrations (the link's academy)
 *   archiveRecords           per resource: people (athletes), tenancy (teams, branches via
 *                            /tenancy/archive/:resource; seasons; business entities)
 *   adminAssignees           GET  /commerce/admin/assignees (cases.manage holders, from iam)
 *   assignCases              POST /commerce/admin/cases/assign
 *   adminDunning             GET  /commerce/admin/dunning (payer, athlete, full dunning state)
 *   financeOverview          GET  /finance/overview (commerce ledger via its API + tenancy names)
 *   privateSessions / createPrivateBooking / cancelPrivateBooking / markPrivateNoShow /
 *   savePrivateCoach / requestPrivateSession / proposePrivateSession / acceptPrivateSession
 *                            /private-sessions… (scheduling; priced bookings place commerce
 *                            orders for the paying guardian through commerce's internal API)
 */

type Writable<T> = T extends string | number | boolean | null | undefined
  ? T
  : T extends readonly (infer U)[]
    ? Writable<U>[]
    : T extends object
      ? { -readonly [K in keyof T]: Writable<T[K]> }
      : T;
const w = <T>(v: T) => v as Writable<T>;
const wire = async <T>(p: unknown): Promise<T> => (await p) as T;
type R<K extends keyof AcademorixClient> = Awaited<ReturnType<AcademorixClient[K]>>;

/** One record at a time through its owner; a permission failure stops the batch. */
async function eachRecord(
  ids: readonly string[],
  fn: (id: string) => Promise<unknown>,
): Promise<R<"archiveRecords">> {
  const archived: string[] = [];
  const failed: { id: string; reason: string }[] = [];
  for (const id of ids) {
    try {
      await fn(id);
      archived.push(id);
    } catch (e) {
      if (isApiError(e, "permission_denied")) throw e;
      failed.push({ id, reason: e instanceof Error ? e.message : "failed" });
    }
  }
  return { archived, failed };
}

async function wearableSuggestion(c: RouteContext, suggestionId: string) {
  const { suggestions } = await c.enc.development.wearableSuggestions({ suggestionId });
  const s = suggestions[0];
  if (!s) throw new ApiError("not_found", "Suggestion not found");
  return wire<R<"decideSuggestion">>(s);
}

export const OPS2_ROUTES: HttpRoutes = {
  tenantContext: {
    service: "tenancy",
    endpoint: "GET /tenancy/tenant-context",
    impl: (c) => () => wire(c.enc.tenancy.tenantContext()),
  },

  // --- commerce settings --------------------------------------------------------------------
  commerceSettings: {
    service: "commerce",
    endpoint: "GET /commerce/admin/settings",
    impl: (c) => () => wire(c.enc.commerce.commerceSettings()),
  },
  updateCommerceSettings: {
    service: "commerce",
    endpoint: "PATCH /commerce/admin/settings",
    impl: (c) => (i) =>
      wire(
        c.enc.commerce.updateCommerceSettings({
          idempotencyKey: i.idempotencyKey,
          patch: w(i.patch),
        }),
      ),
  },
  sessionFillForecast: {
    service: "scheduling",
    endpoint: "GET /scheduling/admin/fill-forecast",
    impl: (c) => (days) =>
      wire(c.enc.scheduling.sessionFillForecast(days ? { days: String(days) } : {})),
  },
  invoicingSettings: {
    service: "commerce",
    endpoint: "GET /commerce/admin/invoicing",
    impl: (c) => () => wire(c.enc.commerce.invoicingSettings()),
  },
  updateZatcaProfile: {
    service: "commerce",
    endpoint: "PUT /commerce/admin/zatca/profiles/:entityId + GET /commerce/admin/invoicing",
    impl: (c) => async (i) => {
      // The invoice counter (ICV) and hash chain are server-owned: `nextIcv` is not sent.
      const { entityId, nextIcv: _icv, ...profile } = i.profile;
      await c.enc.commerce.updateZatcaProfile(entityId, {
        idempotencyKey: i.idempotencyKey,
        ...w(profile),
      });
      return wire(c.enc.commerce.invoicingSettings());
    },
  },
  onboardZatca: {
    service: "commerce",
    endpoint: "POST /commerce/admin/zatca/onboarding/:entityId",
    impl: (c) => (i) =>
      wire(
        c.enc.commerce.onboardZatca(i.entityId, { idempotencyKey: i.idempotencyKey, otp: i.otp }),
      ),
  },
  zatcaSubmissions: {
    service: "commerce",
    endpoint: "GET /commerce/admin/zatca/submissions",
    impl: (c) => async (q) =>
      (await c.enc.commerce.zatcaSubmissions(q?.status ? { status: q.status } : {})).submissions,
  },
  zatcaSandboxCheck: {
    service: "commerce",
    endpoint: "POST /commerce/admin/zatca/sandbox/:entityId",
    impl: (c) => (i) => c.enc.commerce.zatcaSandboxCheck(i.entityId),
  },

  // --- approvals inbox + the owner's snapshot ------------------------------------------------
  approvals: {
    service: "frontdesk",
    endpoint: "GET /front-desk/approvals",
    impl: (c) => (q) => wire(c.enc.frontdesk.approvals(q?.kind ? { kind: q.kind } : {})),
  },
  decideApprovals: {
    service: "frontdesk",
    endpoint: "POST /front-desk/approvals/decide",
    impl: (c) => (i) => wire(c.enc.frontdesk.decideApprovals(w(i))),
  },
  ownerSnapshot: {
    service: "reports",
    endpoint: "GET /reports/snapshot",
    impl: (c) => () => wire(c.enc.reports.ownerSnapshot()),
  },

  // --- player card: assessments + measured-data suggestions ----------------------------------
  updateAttributes: {
    service: "development",
    endpoint:
      "POST /development/cards/:enrollmentId/assessments + GET /people/teams/:teamId/roster",
    impl: (c) => async (i) => {
      const out = await c.enc.development.saveAssessment(i.enrollmentId, {
        idempotencyKey: i.idempotencyKey,
        values: w(i.values),
      });
      // people's placement follows development's `card-updated` event; the card is the truth
      // for the attributes this save wrote.
      const { entries } = await c.enc.people.teamRosterEntries(out.card.team.id);
      const e = entries.find((x) => x.enrollment.id === i.enrollmentId);
      if (!e) throw new ApiError("not_found", "Enrollment not found");
      return wire<R<"updateAttributes">>({ ...e.enrollment, attributes: { ...out.card.values } });
    },
  },
  attributeSuggestions: {
    service: "development",
    endpoint: "GET /development/wearable-suggestions",
    impl: (c) => async (q) =>
      wire(
        (
          await c.enc.development.wearableSuggestions({
            ...(q?.status ? { status: q.status } : {}),
            ...(q?.athleteId ? { athleteId: q.athleteId } : {}),
          })
        ).suggestions,
      ),
  },
  decideSuggestion: {
    service: "development",
    endpoint:
      "PUT /development/suggestions/:suggestionId/decision + GET /development/wearable-suggestions",
    impl: (c) => async (i) => {
      await c.enc.development.decidePbSuggestion(i.suggestionId, {
        idempotencyKey: i.idempotencyKey,
        decision: i.decision,
        ...(i.note !== undefined ? { note: i.note } : {}),
      });
      return wearableSuggestion(c, i.suggestionId);
    },
  },

  // --- public registration link ----------------------------------------------------------------
  submitPublicRegistration: {
    service: "people",
    endpoint: "POST /people/public/:tenantId/registrations",
    impl: (c) => (i) => {
      const { tenantId, ...draft } = i;
      return wire(c.enc.people.submitPublicRegistration(tenantId, w(draft)));
    },
  },

  // --- archive ---------------------------------------------------------------------------------
  archiveRecords: {
    service: "tenancy",
    endpoint: "POST /people/archive/athletes | POST /tenancy/archive/:resource | …",
    impl: (c) => async (i) => {
      const ids = [...i.ids];
      if (ids.length === 0) throw new ApiError("invalid_argument", "Select at least one record");
      switch (i.resource) {
        case "athletes":
          return wire(
            c.enc.people.archiveAthletes({
              idempotencyKey: i.idempotencyKey,
              ids,
              ...(i.reason !== undefined ? { reason: i.reason } : {}),
            }),
          );
        case "teams":
        case "branches":
          return wire(
            c.enc.tenancy.archiveStructure(i.resource, {
              idempotencyKey: i.idempotencyKey,
              ids,
            }),
          );
        case "seasons":
          return eachRecord(ids, (id) =>
            c.enc.tenancy.updateSeasonStatus(id, {
              idempotencyKey: `${i.idempotencyKey}:${id}`,
              status: "archived",
            }),
          );
        case "business-entities":
          return eachRecord(ids, (id) =>
            c.enc.tenancy.setBusinessEntityStatus(id, {
              idempotencyKey: `${i.idempotencyKey}:${id}`,
              status: "archived",
            }),
          );
      }
    },
  },

  // --- B: cases assignment, dunning, the finance overview --------------------------------------
  adminAssignees: {
    service: "commerce",
    endpoint: "GET /commerce/admin/assignees",
    impl: (c) => async () => wire((await c.enc.commerce.adminAssignees()).assignees),
  },
  assignCases: {
    service: "commerce",
    endpoint: "POST /commerce/admin/cases/assign",
    impl: (c) => (i) => wire(c.enc.commerce.assignCases(w(i))),
  },
  adminDunning: {
    service: "commerce",
    endpoint: "GET /commerce/admin/dunning",
    impl: (c) => async () => wire((await c.enc.commerce.adminDunning()).rows),
  },
  financeOverview: {
    service: "finance",
    endpoint: "GET /finance/overview",
    impl: (c) => (i) =>
      wire(
        c.enc.finance.financeOverview({
          from: i.from,
          to: i.to,
          ...(i.branchId ? { branchId: i.branchId } : {}),
        }),
      ),
  },

  // --- private sessions (scheduling; orders through commerce) -------------------------------
  privateSessions: {
    service: "scheduling",
    endpoint: "GET /private-sessions",
    impl: (c) => () => wire(c.enc.scheduling.privateSessions()),
  },
  createPrivateBooking: {
    service: "scheduling",
    endpoint: "POST /private-sessions/bookings",
    impl: (c) => (i) => wire(c.enc.scheduling.createPrivateBooking(w(i))),
  },
  cancelPrivateBooking: {
    service: "scheduling",
    endpoint: "PUT /private-sessions/bookings/:id/cancel",
    impl: (c) => (i) =>
      wire(
        c.enc.scheduling.cancelPrivateBooking(i.bookingId, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
        }),
      ),
  },
  markPrivateNoShow: {
    service: "scheduling",
    endpoint: "PUT /private-sessions/bookings/:id/no-show",
    impl: (c) => (i) =>
      wire(c.enc.scheduling.markPrivateNoShow(i.bookingId, { idempotencyKey: i.idempotencyKey })),
  },
  requestPrivateSession: {
    service: "scheduling",
    endpoint: "POST /private-sessions/requests",
    impl: (c) => (i) => wire(c.enc.scheduling.requestPrivateSession(w(i))),
  },
  proposePrivateSession: {
    service: "scheduling",
    endpoint: "PUT /private-sessions/bookings/:id/propose",
    impl: (c) => (i) =>
      wire(
        c.enc.scheduling.proposePrivateSession(i.bookingId, {
          idempotencyKey: i.idempotencyKey,
          startsAt: i.startsAt,
        }),
      ),
  },
  acceptPrivateSession: {
    service: "scheduling",
    endpoint: "PUT /private-sessions/bookings/:id/accept",
    impl: (c) => (i) =>
      wire(
        c.enc.scheduling.acceptPrivateSession(i.bookingId, {
          idempotencyKey: i.idempotencyKey,
          priceSeen: i.priceSeen,
        }),
      ),
  },
  savePrivateCoach: {
    service: "scheduling",
    endpoint: "PUT /private-sessions/coaches/:staffId",
    impl: (c) => (i) => {
      const { staffId, ...rest } = i;
      return wire(c.enc.scheduling.savePrivateCoach(staffId, w(rest)));
    },
  },
  savePrivateAvailability: {
    service: "scheduling",
    endpoint: "PUT /private-sessions/coaches/:staffId/availability",
    impl: (c) => (i) => {
      const { staffId, ...rest } = i;
      return wire(c.enc.scheduling.savePrivateAvailability(staffId, w(rest)));
    },
  },
  availabilityExceptions: {
    service: "scheduling",
    endpoint: "GET /private-sessions/coaches/:staffId/exceptions",
    impl: (c) => (i) => wire(c.enc.scheduling.availabilityExceptions(i.staffId)),
  },
  addAvailabilityException: {
    service: "scheduling",
    endpoint: "POST /private-sessions/coaches/:staffId/exceptions",
    impl: (c) => (i) => {
      const { staffId, ...rest } = i;
      return wire(c.enc.scheduling.addAvailabilityException(staffId, w(rest)));
    },
  },
  removeAvailabilityException: {
    service: "scheduling",
    endpoint: "DELETE /private-sessions/coaches/:staffId/exceptions/:id",
    impl: (c) => (i) =>
      wire(
        c.enc.scheduling.removeAvailabilityException(i.staffId, i.id, {
          idempotencyKey: i.idempotencyKey,
        }),
      ),
  },
};
