import type { HttpRoutes } from "./routes";

/*
 * The engagement lane's slice of the method map (ENGAGE): dashboard analytics and the front desk.
 * The messaging routes are generated: `routes-messaging.ts` (the four that upload files are the
 * hand file `routes-messaging-custom.ts`). The reports routes are generated: `routes-reports.ts`. Spread into `HTTP_ROUTES`
 * (routes.ts) — its own file so parallel lanes don't edit the same table. Same rules as routes.ts: one entry per contract
 * method; the wire casts are made honest by `routes-engage.fit.ts` (typecheck) and the
 * contract scenarios.
 *
 * `developmentStats` composes development's goals overview (the same read the fixture uses),
 * so it is served by `development`, which is already switched on.
 */

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;

/** Dashboard view filters → the analytics endpoints' query (omit what isn't set). */
const viewQuery = (q?: { branchScopeId?: string | null; teamId?: string | null }) => ({
  ...(q?.branchScopeId ? { branchScopeId: q.branchScopeId } : {}),
  ...(q?.teamId ? { teamId: q.teamId } : {}),
});

export const ENGAGE_ROUTES: HttpRoutes = {
  // --- dashboard analytics (services/insights/reports; developmentStats via development) ----------------
  analyticsOverview: {
    service: "reports",
    endpoint: "GET /reports/analytics/overview",
    impl: (c) => (q) => wire(c.enc.reports.analyticsOverview(viewQuery(q))),
  },
  attendanceStats: {
    service: "reports",
    endpoint: "GET /reports/analytics/attendance",
    impl: (c) => (q) => wire(c.enc.reports.attendanceStats(viewQuery(q))),
  },
  financeStats: {
    service: "reports",
    endpoint: "GET /reports/analytics/finance",
    impl: (c) => (q) => wire(c.enc.reports.financeStats(viewQuery(q))),
  },
  enrollmentStats: {
    service: "reports",
    endpoint: "GET /reports/analytics/enrollment",
    impl: (c) => (q) => wire(c.enc.reports.enrollmentStats(viewQuery(q))),
  },
  engagementStats: {
    service: "reports",
    endpoint: "GET /reports/analytics/engagement",
    impl: (c) => () => wire(c.enc.reports.engagementStats()),
  },
  developmentStats: {
    service: "development",
    endpoint: "GET /development/goals-overview",
    impl: (c) => async (q) => {
      // Goals answer for the viewer's own reach (a coach: their teams) — development decides.
      const g = await c.enc.development.teamGoals(q?.teamId ? { teamId: q.teamId } : {});
      return {
        asOf: new Date(c.now()).toISOString(),
        goals: {
          active: g.counts["active"] ?? 0,
          behind: g.behind,
          dueSoon: g.dueSoon,
          proposed: g.counts["proposed"] ?? 0,
          // Goals keep their achieved / missed dates (ANALYTICS.md `dev.goals_achieved`).
          achieved: { value: g.settled.achieved.value, previous: g.settled.achieved.previous },
          missed: { value: g.settled.missed.value, previous: g.settled.missed.previous },
        },
      };
    },
  },
  athletePerformance: {
    service: "development",
    endpoint: "GET /development/athletes/:athleteId/performance",
    impl: (c) => (athleteId) => wire(c.enc.development.athletePerformance(athleteId)),
  },
  frontDeskToday: {
    service: "frontdesk",
    endpoint: "GET /front-desk/today",
    impl: (c) => () => wire(c.enc.frontdesk.frontDeskToday()),
  },

  // --- front desk (services/academy/front-desk) -----------------------------------------------------
  receptionBoard: {
    service: "frontdesk",
    endpoint: "GET /front-desk/board",
    impl: (c) => (q) => wire(c.enc.frontdesk.receptionBoard({ ...q })),
  },
  deskCheckIn: {
    service: "frontdesk",
    endpoint: "POST /front-desk/check-in",
    impl: (c) => (i) =>
      wire(
        c.enc.frontdesk.deskCheckIn({
          idempotencyKey: i.idempotencyKey,
          eventId: i.eventId,
          athleteIds: [...i.athleteIds],
          stage: i.stage,
          observedAt: i.observedAt,
        }),
      ),
  },
  checkInGates: {
    service: "attendance",
    endpoint: "GET /attendance/gates",
    impl: (c) => async () =>
      (await c.enc.attendance.listGates()).gates
        .filter((g) => g.status === "active")
        .map((g) => ({ id: g.id, label: g.label, scopePath: g.scopePath })),
  },
  gateCheckIn: {
    service: "attendance",
    endpoint: "POST /attendance/check-in",
    impl: (c) => (i) =>
      wire(
        c.enc.attendance.checkIn({
          idempotencyKey: i.idempotencyKey,
          uid: i.uid,
          gateId: i.gateId,
        }),
      ),
  },
  deskVerifyPickup: {
    service: "frontdesk",
    endpoint: "POST /front-desk/pickup",
    impl: (c) => (i) =>
      wire(
        c.enc.frontdesk.deskVerifyPickup({
          idempotencyKey: i.idempotencyKey,
          eventId: i.eventId,
          ...(i.athleteId ? { athleteId: i.athleteId } : {}),
          presented: { ...i.presented },
        }),
      ),
  },
  walkInLookup: {
    service: "frontdesk",
    endpoint: "GET /front-desk/walk-in",
    impl: (c) => async (q) =>
      wire((await c.enc.frontdesk.walkInLookupEndpoint({ q: q.q })).matches),
  },
  stationBoard: {
    service: "frontdesk",
    endpoint: "GET /front-desk/station/board",
    impl: (c) => () => wire(c.enc.frontdesk.stationBoard()),
  },
  stationLookup: {
    service: "frontdesk",
    endpoint: "POST /front-desk/station/lookup",
    impl: (c) => async (q) => wire((await c.enc.frontdesk.stationLookup({ q: q.q })).matches),
  },
  stationCheckIn: {
    service: "frontdesk",
    endpoint: "POST /front-desk/station/check-in",
    impl: (c) => (i) =>
      wire(
        c.enc.frontdesk.stationCheckIn({
          idempotencyKey: i.idempotencyKey,
          eventId: i.eventId,
          athleteId: i.athleteId,
          method: i.method,
        }),
      ),
  },
  visitorLog: {
    service: "frontdesk",
    endpoint: "GET /front-desk/visitors",
    impl: (c) => (q) => wire(c.enc.frontdesk.visitorLog({ ...q })),
  },
  checkInVisitor: {
    service: "frontdesk",
    endpoint: "POST /front-desk/visitors",
    impl: (c) => (i) =>
      wire(
        c.enc.frontdesk.checkInVisitor({
          idempotencyKey: i.idempotencyKey,
          name: i.name,
          company: i.company ?? null,
          purpose: i.purpose,
          hostName: i.hostName,
          hostUserId: i.hostUserId ?? null,
          area: i.area,
          ...(i.nearMinors !== undefined ? { nearMinors: i.nearMinors } : {}),
          escortUserId: i.escortUserId ?? null,
        }),
      ),
  },
  checkOutVisitor: {
    service: "frontdesk",
    endpoint: "PUT /front-desk/visitors/:visitorId/check-out",
    impl: (c) => (i) =>
      wire(c.enc.frontdesk.checkOutVisitor(i.visitorId, { idempotencyKey: i.idempotencyKey })),
  },
  assignVisitorEscort: {
    service: "frontdesk",
    endpoint: "PUT /front-desk/visitors/:visitorId/escort",
    impl: (c) => (i) =>
      wire(
        c.enc.frontdesk.assignVisitorEscort(i.visitorId, {
          idempotencyKey: i.idempotencyKey,
          escortUserId: i.escortUserId,
        }),
      ),
  },
  dayPassVenues: {
    service: "frontdesk",
    endpoint: "GET /front-desk/day-pass-venues",
    impl: (c) => async (q) => wire((await c.enc.frontdesk.dayPassVenues({ ...q })).venues),
  },
  dayPasses: {
    service: "frontdesk",
    endpoint: "GET /front-desk/day-passes",
    impl: (c) => async (q) => wire((await c.enc.frontdesk.dayPasses({ ...q })).passes),
  },
  sellDayPass: {
    service: "frontdesk",
    endpoint: "POST /front-desk/day-passes",
    impl: (c) => (i) =>
      wire(
        c.enc.frontdesk.sellDayPass({
          idempotencyKey: i.idempotencyKey,
          venueId: i.venueId,
          validOn: i.validOn,
          holderNames: [...i.holderNames],
          payerUserId: i.payerUserId,
        }),
      ),
  },
  redeemDayPass: {
    service: "frontdesk",
    endpoint: "PUT /front-desk/day-passes/:passId/redeem",
    impl: (c) => (i) =>
      wire(c.enc.frontdesk.redeemDayPass(i.passId, { idempotencyKey: i.idempotencyKey })),
  },
  tillState: {
    service: "frontdesk",
    endpoint: "GET /front-desk/till",
    impl: (c) => () => wire(c.enc.frontdesk.tillState()),
  },
  openTill: {
    service: "frontdesk",
    endpoint: "POST /front-desk/till/open",
    impl: (c) => (i) => wire(c.enc.frontdesk.openTill({ ...i })),
  },
  recordTillMovement: {
    service: "frontdesk",
    endpoint: "POST /front-desk/till/movements",
    impl: (c) => (i) => wire(c.enc.frontdesk.recordTillMovement({ ...i })),
  },
  takeTillPayment: {
    service: "frontdesk",
    endpoint: "POST /front-desk/till/orders/:orderId/payment",
    impl: (c) => (i) =>
      wire(
        c.enc.frontdesk.takeTillPayment(i.orderId, {
          idempotencyKey: i.idempotencyKey,
          method: i.method,
          reference: i.reference,
        }),
      ),
  },
  closeTill: {
    service: "frontdesk",
    endpoint: "POST /front-desk/till/close",
    impl: (c) => (i) =>
      wire(
        c.enc.frontdesk.closeTill({
          idempotencyKey: i.idempotencyKey,
          countedMinor: i.countedMinor,
          reason: i.reason ?? null,
        }),
      ),
  },
  reviewTill: {
    service: "frontdesk",
    endpoint: "PUT /front-desk/till/:sessionId/review",
    impl: (c) => (i) =>
      wire(
        c.enc.frontdesk.reviewTill(i.sessionId, {
          idempotencyKey: i.idempotencyKey,
          note: i.note,
        }),
      ),
  },
  tillDay: {
    service: "frontdesk",
    endpoint: "GET /front-desk/till/day",
    impl: (c) => (q) => wire(c.enc.frontdesk.tillDay({ ...q })),
  },
  tillReceipt: {
    service: "frontdesk",
    endpoint: "GET /front-desk/till/receipts/:movementId",
    impl: (c) => (q) => wire(c.enc.frontdesk.tillReceipt(q.movementId)),
  },
};
