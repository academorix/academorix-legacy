/**
 * Type-level drift check of the engage routes: every wire serves its contract result (the
 * held-replies notice of ACA-2889's follow-up included).
 */
import type { AcademorixClient } from "../client";
import type Client from "../generated/encore-client";

/*
 * Type-level drift check for `ENGAGE_ROUTES` (routes-engage.ts): the wire each endpoint returns
 * must serve the contract result — every contract field present, with the same kind of value
 * (the wire widens ids and literal unions to strings). Regenerate the client first:
 * `pnpm --filter @academorix/backend gen:client`. `developmentStats` is composed in the route
 * from development's goals overview (typed there), so it has no row here.
 */

type Out<K extends keyof AcademorixClient> = Awaited<ReturnType<AcademorixClient[K]>>;
type Wire<S extends keyof Client, M extends keyof Client[S]> = Client[S][M] extends (
  ...a: never[]
) => Promise<infer R>
  ? R
  : never;
/** Records keyed by a closed union (categories, channels, personas…) travel as `Record<string, …>`. */
type Widen<T> = T extends string
  ? string
  : T extends number
    ? number
    : T extends boolean
      ? boolean
      : T extends null | undefined
        ? T
        : T extends readonly (infer U)[]
          ? readonly Widen<U>[]
          : T extends object
            ? string extends keyof T
              ? Record<string, Widen<T[keyof T]>>
              : [keyof T] extends [string]
                ? IsClosedRecord<T> extends true
                  ? Record<string, Widen<T[keyof T]>>
                  : { [K in keyof T]: Widen<T[K]> }
                : { [K in keyof T]: Widen<T[K]> }
            : T;
/** A record whose keys are a union of many literals with one value type (e.g. per category). */
type IsClosedRecord<T> = [keyof T] extends [RecordKeys] ? true : false;
type RecordKeys = never;
type Serves<W, C> = [W] extends [Widen<C>] ? true : false;
const fits = <T extends true>(v: T) => v;

export const ENGAGE_ROUTE_SERVES = {
  messageInbox: fits<Serves<Wire<"messaging", "messageInbox">, Out<"messageInbox">>>(true),
  messageThread: fits<Serves<Wire<"messaging", "messageThread">, Out<"messageThread">>>(true),
  previewThread: fits<Serves<Wire<"messaging", "previewThread">, Out<"previewThread">>>(true),
  startThread: fits<Serves<Wire<"messaging", "startThread">, Out<"startThread">>>(true),
  sendBroadcast: fits<Serves<Wire<"messaging", "sendBroadcast">, Out<"sendBroadcast">>>(true),
  sendMessage: fits<Serves<Wire<"messaging", "sendMessage">, Out<"sendMessage">>>(true),
  startGroup: fits<Serves<Wire<"messaging", "startGroup">, Out<"startGroup">>>(true),
  markDelivered: fits<Serves<Wire<"messaging", "markDelivered">, Out<"markDelivered">>>(true),
  replyPrivately: fits<Serves<Wire<"messaging", "replyPrivately">, Out<"replyPrivately">>>(true),
  markThreadRead: fits<Serves<Wire<"messaging", "markThreadRead">, Out<"markThreadRead">>>(true),
  muteThread: fits<Serves<Wire<"messaging", "muteThread">, Out<"muteThread">>>(true),
  reactToMessage: fits<Serves<Wire<"messaging", "reactToMessage">, Out<"reactToMessage">>>(true),
  messagingQuickReactions:
    fits<Serves<Wire<"messaging", "messagingQuickReactions">, Out<"messagingQuickReactions">>>(
      true,
    ),
  updateMessagingQuickReactions:
    fits<
      Serves<
        Wire<"messaging", "updateMessagingQuickReactions">,
        Out<"updateMessagingQuickReactions">
      >
    >(true),
  messagingCrestReaction:
    fits<Serves<Wire<"messaging", "messagingCrestReaction">, Out<"messagingCrestReaction">>>(true),
  editMessage: fits<Serves<Wire<"messaging", "editMessage">, Out<"editMessage">>>(true),
  pinThread: fits<Serves<Wire<"messaging", "pinThread">, Out<"pinThread">>>(true),
  archiveThread: fits<Serves<Wire<"messaging", "archiveThread">, Out<"archiveThread">>>(true),
  reportMessage: fits<Serves<Wire<"messaging", "reportMessage">, Out<"reportMessage">>>(true),
  searchMessages: fits<Serves<Wire<"messaging", "searchMessages">, Out<"searchMessages">>>(true),
  heldRepliesNotice:
    fits<Serves<Wire<"messaging", "heldRepliesNotice">, Out<"heldRepliesNotice">>>(true),
  messageContacts:
    fits<Serves<Wire<"messaging", "messageContacts">["contacts"], Out<"messageContacts">>>(true),
  // hideMessage: the wire says `hidden: boolean`, the contract the literal `true` (always true on success).
  analyticsOverview:
    fits<Serves<Wire<"reports", "analyticsOverview">, Out<"analyticsOverview">>>(true),
  attendanceStats: fits<Serves<Wire<"reports", "attendanceStats">, Out<"attendanceStats">>>(true),
  financeStats: fits<Serves<Wire<"reports", "financeStats">, Out<"financeStats">>>(true),
  enrollmentStats: fits<Serves<Wire<"reports", "enrollmentStats">, Out<"enrollmentStats">>>(true),
  engagementStats: fits<Serves<Wire<"reports", "engagementStats">, Out<"engagementStats">>>(true),
  reportCatalog: fits<Serves<Wire<"reports", "reportCatalog">, Out<"reportCatalog">>>(true),
  attendanceAnalytics:
    fits<Serves<Wire<"reports", "attendanceAnalytics">, Out<"attendanceAnalytics">>>(true),
  runReport: fits<Serves<Wire<"reports", "runReport">, Out<"runReport">>>(true),
  exportReport: fits<Serves<Wire<"reports", "exportReport">, Out<"exportReport">>>(true),
  recordReportPrint:
    fits<Serves<Wire<"reports", "recordReportPrint">, Out<"recordReportPrint">>>(true),
  termReviewAthletes:
    fits<Serves<Wire<"reports", "termReviewAthletes">["athletes"], Out<"termReviewAthletes">>>(
      true,
    ),
  termReview: fits<Serves<Wire<"reports", "termReview">, Out<"termReview">>>(true),
  exportTermReview:
    fits<Serves<Wire<"reports", "exportTermReview">, Out<"exportTermReview">>>(true),
  saveReport: fits<Serves<Wire<"reports", "saveReport">, Out<"saveReport">>>(true),
  saveReportSchedule:
    fits<Serves<Wire<"reports", "saveReportSchedule">, Out<"saveReportSchedule">>>(true),
  previewReportDigest:
    fits<Serves<Wire<"reports", "previewReportDigest">, Out<"previewReportDigest">>>(true),
  savedReports: fits<Serves<Wire<"reports", "savedReports">["reports"], Out<"savedReports">>>(true),
  savedReportSummary:
    fits<Serves<Wire<"reports", "savedReportSummary">, Out<"savedReportSummary">>>(true),
  reportRecipients:
    fits<Serves<Wire<"reports", "reportRecipients">["recipients"], Out<"reportRecipients">>>(true),
  reportSchedules:
    fits<Serves<Wire<"reports", "reportSchedules">["schedules"], Out<"reportSchedules">>>(true),
  // removeSavedReport: `removed: boolean` on the wire, the literal `true` in the contract.
  frontDeskToday: fits<Serves<Wire<"frontdesk", "frontDeskToday">, Out<"frontDeskToday">>>(true),
  gateCheckIn: fits<Serves<Wire<"attendance", "checkIn">, Out<"gateCheckIn">>>(true),
  receptionBoard: fits<Serves<Wire<"frontdesk", "receptionBoard">, Out<"receptionBoard">>>(true),
  receptionScreen: fits<Serves<Wire<"frontdesk", "receptionScreen">, Out<"receptionScreen">>>(true),
  deskCheckIn: fits<Serves<Wire<"frontdesk", "deskCheckIn">, Out<"deskCheckIn">>>(true),
  deskVerifyPickup:
    fits<Serves<Wire<"frontdesk", "deskVerifyPickup">, Out<"deskVerifyPickup">>>(true),
  visitorLog: fits<Serves<Wire<"frontdesk", "visitorLog">, Out<"visitorLog">>>(true),
  checkInVisitor: fits<Serves<Wire<"frontdesk", "checkInVisitor">, Out<"checkInVisitor">>>(true),
  checkOutVisitor: fits<Serves<Wire<"frontdesk", "checkOutVisitor">, Out<"checkOutVisitor">>>(true),
  assignVisitorEscort:
    fits<Serves<Wire<"frontdesk", "assignVisitorEscort">, Out<"assignVisitorEscort">>>(true),
  sellDayPass: fits<Serves<Wire<"frontdesk", "sellDayPass">, Out<"sellDayPass">>>(true),
  redeemDayPass: fits<Serves<Wire<"frontdesk", "redeemDayPass">, Out<"redeemDayPass">>>(true),
  walkInLookup:
    fits<Serves<Wire<"frontdesk", "walkInLookupEndpoint">["matches"], Out<"walkInLookup">>>(true),
  stationBoard: fits<Serves<Wire<"frontdesk", "stationBoard">, Out<"stationBoard">>>(true),
  stationLookup:
    fits<Serves<Wire<"frontdesk", "stationLookup">["matches"], Out<"stationLookup">>>(true),
  stationCheckIn: fits<Serves<Wire<"frontdesk", "stationCheckIn">, Out<"stationCheckIn">>>(true),
  dayPassVenues:
    fits<Serves<Wire<"frontdesk", "dayPassVenues">["venues"], Out<"dayPassVenues">>>(true),
  dayPasses: fits<Serves<Wire<"frontdesk", "dayPasses">["passes"], Out<"dayPasses">>>(true),
  tillState: fits<Serves<Wire<"frontdesk", "tillState">, Out<"tillState">>>(true),
  openTill: fits<Serves<Wire<"frontdesk", "openTill">, Out<"openTill">>>(true),
  recordTillMovement:
    fits<Serves<Wire<"frontdesk", "recordTillMovement">, Out<"recordTillMovement">>>(true),
  takeTillPayment: fits<Serves<Wire<"frontdesk", "takeTillPayment">, Out<"takeTillPayment">>>(true),
  closeTill: fits<Serves<Wire<"frontdesk", "closeTill">, Out<"closeTill">>>(true),
  reviewTill: fits<Serves<Wire<"frontdesk", "reviewTill">, Out<"reviewTill">>>(true),
  tillDay: fits<Serves<Wire<"frontdesk", "tillDay">, Out<"tillDay">>>(true),
  tillReceipt: fits<Serves<Wire<"frontdesk", "tillReceipt">, Out<"tillReceipt">>>(true),
  athletePerformance:
    fits<Serves<Wire<"development", "athletePerformance">, Out<"athletePerformance">>>(true),
};
