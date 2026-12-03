/**
 * The engage part of the HTTP adapter's method map: messaging, reports, the front desk and the
 * other engagement reads, each contract method to its Encore endpoint (ACA-2889 follow-up: the
 * held-replies notice).
 */
import type { FileDraft } from "@academorix/domain";

import type Client from "../generated/encore-client";
import type { HttpRoutes } from "./routes";
import { uploadFile } from "./routes-ops";

/*
 * The engagement lane's slice of the method map (ENGAGE): messaging, reports + dashboard
 * analytics, and the front desk. Spread into `HTTP_ROUTES` (routes.ts) — its own file so
 * parallel lanes don't edit the same table. Same rules as routes.ts: one entry per contract
 * method; the wire casts are made honest by `routes-engage.fit.ts` (typecheck) and the
 * contract scenarios.
 *
 * `developmentStats` composes development's goals overview (the same read the fixture uses),
 * so it is served by `development`, which is already switched on.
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

/** Upload a message's attachments (files service, purpose `message`) and return their ids. */
async function attach(
  enc: Client,
  key: string,
  files: readonly FileDraft[] | undefined,
): Promise<string[] | undefined> {
  if (!files?.length) return undefined;
  const ids: string[] = [];
  // Sequential: each step's idempotency key is the caller's, suffixed per file.
  for (const [i, f] of files.entries())
    ids.push(await uploadFile(enc, `${key}.f${i}`, "message", f));
  return ids;
}

/** Dashboard view filters → the analytics endpoints' query (omit what isn't set). */
const viewQuery = (q?: { branchScopeId?: string | null; teamId?: string | null }) => ({
  ...(q?.branchScopeId ? { branchScopeId: q.branchScopeId } : {}),
  ...(q?.teamId ? { teamId: q.teamId } : {}),
});

export const ENGAGE_ROUTES: HttpRoutes = {
  // --- messaging (services/academorix/messaging) -------------------------------------------------------
  messageInbox: {
    service: "messaging",
    endpoint: "GET /messages",
    impl: (c) => (q) => wire(c.enc.messaging.messageInbox({ ...q })),
  },
  messageThread: {
    service: "messaging",
    endpoint: "GET /messages/threads/:threadId",
    impl: (c) => (id) => wire(c.enc.messaging.messageThread(id)),
  },
  messageContacts: {
    service: "messaging",
    endpoint: "GET /messages/contacts",
    impl: (c) => async (q) => wire((await c.enc.messaging.messageContacts({ ...q })).contacts),
  },
  previewThread: {
    service: "messaging",
    endpoint: "POST /messages/preview",
    impl: (c) => (i) =>
      wire(
        c.enc.messaging.previewThread({
          userIds: [...i.userIds],
          ...(i.group ? { group: true } : {}),
        }),
      ),
  },
  startThread: {
    service: "messaging",
    endpoint: "POST /messages/threads",
    impl: (c) => async (i) => {
      const fileIds = await attach(c.enc, i.idempotencyKey, i.attachments);
      return wire(
        c.enc.messaging.startThread({
          idempotencyKey: i.idempotencyKey,
          subject: i.subject,
          userIds: [...i.userIds],
          athleteId: i.athleteId ?? null,
          body: i.body,
          ...(fileIds ? { fileIds } : {}),
          ...(i.mentions?.length ? { mentions: [...i.mentions] } : {}),
        }),
      );
    },
  },
  sendBroadcast: {
    service: "messaging",
    endpoint: "POST /messages/broadcasts",
    impl: (c) => async (i) => {
      const fileIds = await attach(c.enc, i.idempotencyKey, i.attachments);
      return wire(
        c.enc.messaging.sendBroadcast({
          idempotencyKey: i.idempotencyKey,
          subject: i.subject,
          teamId: i.teamId,
          body: i.body,
          ...(fileIds ? { fileIds } : {}),
          ...(i.namePrefix ? { namePrefix: i.namePrefix } : {}),
        }),
      );
    },
  },
  startGroup: {
    service: "messaging",
    endpoint: "POST /messages/groups",
    impl: (c) => async (i) => {
      const fileIds = await attach(c.enc, i.idempotencyKey, i.attachments);
      return wire(
        c.enc.messaging.startGroup({
          idempotencyKey: i.idempotencyKey,
          subject: i.subject,
          ...(i.teamId ? { teamId: i.teamId } : {}),
          ...(i.userIds?.length ? { userIds: [...i.userIds] } : {}),
          athleteId: i.athleteId ?? null,
          body: i.body,
          ...(fileIds ? { fileIds } : {}),
          ...(i.mentions?.length ? { mentions: [...i.mentions] } : {}),
          ...(i.namePrefix ? { namePrefix: i.namePrefix } : {}),
        }),
      );
    },
  },
  markDelivered: {
    service: "messaging",
    endpoint: "PUT /messages/delivered",
    impl: (c) => (i) =>
      wire(c.enc.messaging.markDelivered(i?.threadId ? { threadId: i.threadId } : {})),
  },
  sendMessage: {
    service: "messaging",
    endpoint: "POST /messages/threads/:threadId/messages",
    impl: (c) => async (i) => {
      const fileIds = await attach(c.enc, i.idempotencyKey, i.attachments);
      return wire(
        c.enc.messaging.sendMessage(i.threadId, {
          idempotencyKey: i.idempotencyKey,
          body: i.body,
          ...(fileIds ? { fileIds } : {}),
          ...(i.mentions?.length ? { mentions: [...i.mentions] } : {}),
          ...(i.replyToMessageId ? { replyToMessageId: i.replyToMessageId } : {}),
        }),
      );
    },
  },
  reactToMessage: {
    service: "messaging",
    endpoint: "PUT /messages/:messageId/reactions",
    impl: (c) => (i) =>
      wire(
        c.enc.messaging.reactToMessage(i.messageId, {
          idempotencyKey: i.idempotencyKey,
          emoji: i.emoji,
          on: i.on,
        }),
      ),
  },
  messagingQuickReactions: {
    service: "messaging",
    endpoint: "GET /messages/quick-reactions",
    impl: (c) => () => wire(c.enc.messaging.messagingQuickReactions()),
  },
  updateMessagingQuickReactions: {
    service: "messaging",
    endpoint: "PUT /messages/quick-reactions",
    impl: (c) => (i) =>
      wire(
        c.enc.messaging.updateMessagingQuickReactions({
          idempotencyKey: i.idempotencyKey,
          reactions: [...i.reactions],
        }),
      ),
  },
  messagingCrestReaction: {
    service: "messaging",
    endpoint: "GET /messages/crest-reaction",
    impl: (c) => () => wire(c.enc.messaging.messagingCrestReaction()),
  },
  editMessage: {
    service: "messaging",
    endpoint: "PATCH /messages/:messageId",
    impl: (c) => (i) =>
      wire(
        c.enc.messaging.editMessage(i.messageId, {
          idempotencyKey: i.idempotencyKey,
          body: i.body,
        }),
      ),
  },
  pinThread: {
    service: "messaging",
    endpoint: "PUT /messages/threads/:threadId/pin",
    impl: (c) => (i) =>
      wire(c.enc.messaging.pinThread(i.threadId, { idempotencyKey: i.idempotencyKey, on: i.on })),
  },
  archiveThread: {
    service: "messaging",
    endpoint: "PUT /messages/threads/:threadId/archive",
    impl: (c) => (i) =>
      wire(
        c.enc.messaging.archiveThread(i.threadId, { idempotencyKey: i.idempotencyKey, on: i.on }),
      ),
  },
  replyPrivately: {
    service: "messaging",
    endpoint: "POST /messages/threads/:threadId/reply-privately",
    impl: (c) => (i) =>
      wire(
        c.enc.messaging.replyPrivately(i.threadId, {
          idempotencyKey: i.idempotencyKey,
          body: i.body,
        }),
      ),
  },
  markThreadRead: {
    service: "messaging",
    endpoint: "PUT /messages/threads/:threadId/read",
    impl: (c) => (i) => wire(c.enc.messaging.markThreadRead(i.threadId)),
  },
  muteThread: {
    service: "messaging",
    endpoint: "PUT /messages/threads/:threadId/mute",
    impl: (c) => (i) =>
      wire(
        c.enc.messaging.muteThread(i.threadId, {
          idempotencyKey: i.idempotencyKey,
          until: i.until,
        }),
      ),
  },
  hideMessage: {
    service: "messaging",
    endpoint: "PUT /messages/:messageId/hide",
    impl: (c) => (i) =>
      wire(c.enc.messaging.hideMessage(i.messageId, { idempotencyKey: i.idempotencyKey })),
  },
  reportMessage: {
    service: "messaging",
    endpoint: "POST /messages/:messageId/report",
    impl: (c) => (i) =>
      wire(
        c.enc.messaging.reportMessage(i.messageId, {
          idempotencyKey: i.idempotencyKey,
          note: i.note,
          ...(i.athleteId ? { athleteId: i.athleteId } : {}),
        }),
      ),
  },

  searchMessages: {
    service: "messaging",
    endpoint: "GET /messages/search",
    impl: (c) => (q) => wire(c.enc.messaging.searchMessages({ ...q })),
  },
  heldRepliesNotice: {
    service: "messaging",
    endpoint: "GET /messages/held-replies",
    impl: (c) => () => wire(c.enc.messaging.heldRepliesNotice()),
  },

  // --- dashboard analytics (services/academorix/reports; developmentStats via development) ----------------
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

  // --- reports (services/academorix/reports) -----------------------------------------------------------
  reportCatalog: {
    service: "reports",
    endpoint: "GET /reports/catalog",
    impl: (c) => () => wire(c.enc.reports.reportCatalog()),
  },
  attendanceAnalytics: {
    service: "reports",
    endpoint: "GET /reports/attendance",
    impl: (c) => (q) =>
      wire(
        c.enc.reports.attendanceAnalytics({
          period: q.period,
          from: q.from,
          to: q.to,
          branchScopeId: q.branchScopeId ?? undefined,
          sportKey: q.sportKey ?? undefined,
          teamId: q.teamId ?? undefined,
          groupBy: q.groupBy,
          coachStaffId: q.coachStaffId ?? undefined,
        }),
      ),
  },
  runReport: {
    service: "reports",
    endpoint: "POST /reports/run",
    impl: (c) => (i) =>
      wire(
        c.enc.reports.runReport({
          key: i.key,
          filters: w(i.filters),
          groupBy: i.groupBy,
          ...(i.cursor ? { cursor: i.cursor } : {}),
        }),
      ),
  },
  exportReport: {
    service: "reports",
    endpoint: "POST /reports/export",
    impl: (c) => (i) =>
      wire(
        c.enc.reports.exportReport({
          idempotencyKey: i.idempotencyKey,
          key: i.key,
          filters: w(i.filters),
          groupBy: i.groupBy,
          ...(i.reason ? { reason: i.reason } : {}),
        }),
      ),
  },
  recordReportPrint: {
    service: "reports",
    endpoint: "POST /reports/print",
    impl: (c) => (i) =>
      wire(
        c.enc.reports.recordReportPrint({
          idempotencyKey: i.idempotencyKey,
          key: i.key,
          filters: w(i.filters),
          groupBy: i.groupBy,
          ...(i.reason ? { reason: i.reason } : {}),
        }),
      ),
  },
  termReviewAthletes: {
    service: "reports",
    endpoint: "GET /reports/term-review/athletes",
    impl: (c) => async () => wire((await c.enc.reports.termReviewAthletes()).athletes),
  },
  termReview: {
    service: "reports",
    endpoint: "GET /reports/athletes/:athleteId/term-review",
    impl: (c) => (athleteId, q) =>
      wire(
        c.enc.reports.termReview(athleteId, {
          period: q.period,
          ...(q.from ? { from: q.from } : {}),
          ...(q.to ? { to: q.to } : {}),
          ...(q.audience ? { audience: q.audience } : {}),
        }),
      ),
  },
  exportTermReview: {
    service: "reports",
    endpoint: "POST /reports/athletes/:athleteId/term-review/export",
    impl: (c) => (i) =>
      wire(
        c.enc.reports.exportTermReview(i.athleteId, {
          idempotencyKey: i.idempotencyKey,
          period: i.period,
          ...(i.from ? { from: i.from } : {}),
          ...(i.to ? { to: i.to } : {}),
          ...(i.audience ? { audience: i.audience } : {}),
          format: i.format,
          ...(i.reason ? { reason: i.reason } : {}),
        }),
      ),
  },
  savedReports: {
    service: "reports",
    endpoint: "GET /reports/saved",
    impl: (c) => async () => wire((await c.enc.reports.savedReports()).reports),
  },
  savedReportSummary: {
    service: "reports",
    endpoint: "GET /reports/saved/summary",
    impl: (c) => () => wire(c.enc.reports.savedReportSummary()),
  },
  saveReport: {
    service: "reports",
    endpoint: "POST /reports/saved",
    impl: (c) => (i) =>
      wire(
        c.enc.reports.saveReport({
          idempotencyKey: i.idempotencyKey,
          id: i.id,
          name: i.name,
          key: i.key,
          filters: w(i.filters),
          groupBy: i.groupBy,
          shared: i.shared,
        }),
      ),
  },
  removeSavedReport: {
    service: "reports",
    endpoint: "DELETE /reports/saved/:id",
    impl: (c) => (i) =>
      wire(c.enc.reports.removeSavedReport(i.id, { idempotencyKey: i.idempotencyKey })),
  },
  reportRecipients: {
    service: "reports",
    endpoint: "GET /reports/recipients",
    impl: (c) => async () => wire((await c.enc.reports.reportRecipients()).recipients),
  },
  reportSchedules: {
    service: "reports",
    endpoint: "GET /reports/schedules",
    impl: (c) => async () => wire((await c.enc.reports.reportSchedules()).schedules),
  },
  saveReportSchedule: {
    service: "reports",
    endpoint: "POST /reports/schedules",
    impl: (c) => (i) =>
      wire(
        c.enc.reports.saveReportSchedule({
          idempotencyKey: i.idempotencyKey,
          id: i.id,
          savedReportId: i.savedReportId,
          cadence: i.cadence,
          weekday: i.weekday,
          dayOfMonth: i.dayOfMonth,
          hour: i.hour,
          recipientUserIds: [...i.recipientUserIds],
          attachCsv: i.attachCsv,
          active: i.active,
        }),
      ),
  },
  previewReportDigest: {
    service: "reports",
    endpoint: "GET /reports/schedules/:scheduleId/digest",
    impl: (c) => (q) =>
      wire(
        c.enc.reports.previewReportDigest(
          q.scheduleId,
          q.recipientUserId ? { recipientUserId: q.recipientUserId } : {},
        ),
      ),
  },

  // --- front desk (services/desk/front-desk) -----------------------------------------------------
  receptionBoard: {
    service: "frontdesk",
    endpoint: "GET /front-desk/board",
    impl: (c) => (q) => wire(c.enc.frontdesk.receptionBoard({ ...q })),
  },
  receptionScreen: {
    service: "frontdesk",
    endpoint: "GET /front-desk/reception-screen",
    impl: (c) => (q) => wire(c.enc.frontdesk.receptionScreen({ ...q })),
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
          paymentMethodId: i.paymentMethodId ?? null,
          payerConsented: i.payerConsented ?? false,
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
