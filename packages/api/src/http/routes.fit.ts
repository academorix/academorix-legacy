import type { AcademorixClient } from "../client";
import type Client from "../generated/encore-client";

/*
 * Type-level drift check for `HTTP_ROUTES` (runs in `pnpm typecheck`, like the backend's
 * `services/lib/contracts.test.ts`): every http-backed method's contract result must fit the
 * wire type its endpoint returns, field for field (the wire only widens branded ids and
 * literal unions to strings). When a backend change breaks one, either fix the wire or move
 * the method back to the fixture in `routes.ts`. Regenerate the client first:
 * `pnpm --filter @academorix/backend gen:client`.
 */

type Writable<T> = T extends string | number | boolean | null | undefined
  ? T
  : T extends (...args: never[]) => unknown
    ? T
    : T extends readonly (infer U)[]
      ? Writable<U>[]
      : T extends object
        ? { -readonly [K in keyof T]: Writable<T[K]> }
        : T;
type Fits<C, W> = [Writable<C>] extends [W] ? true : false;
type Out<K extends keyof AcademorixClient> = Awaited<ReturnType<AcademorixClient[K]>>;
type Wire<S extends keyof Client, M extends keyof Client[S]> = Client[S][M] extends (
  ...a: never[]
) => Promise<infer R>
  ? R
  : never;
const fits = <T extends true>(v: T) => v;

type ElementOf<T> = T extends readonly (infer U)[] ? U : never;

export const ROUTE_FITS = {
  accountAcademies:
    fits<
      Fits<
        ElementOf<Out<"accountAcademies">>,
        Wire<"tenancy", "accountAcademies">["academies"][number]
      >
    >(true),
  businessEntities:
    fits<
      Fits<
        ElementOf<Out<"businessEntities">>,
        Wire<"tenancy", "businessEntities">["entities"][number]
      >
    >(true),
  tenancy: fits<Fits<Out<"tenancy">, Wire<"tenancy", "context">>>(true),
  switchTenant: fits<Fits<Out<"switchTenant">, Wire<"identity", "switchTenant">>>(true),
  saveScopeNode: fits<Fits<Out<"saveScopeNode">, Wire<"tenancy", "saveScopeNode">>>(true),
  setScopeLevels: fits<Fits<Out<"setScopeLevels">, Wire<"tenancy", "setScopeLevels">>>(true),
  account: fits<Fits<Out<"account">, Wire<"tenancy", "account">>>(true),
  createBusinessEntity:
    fits<Fits<Out<"createBusinessEntity">, Wire<"tenancy", "createBusinessEntity">>>(true),
  updateBusinessEntity:
    fits<Fits<Out<"updateBusinessEntity">, Wire<"tenancy", "updateBusinessEntity">>>(true),
  setBusinessEntityStatus:
    fits<Fits<Out<"setBusinessEntityStatus">, Wire<"tenancy", "setBusinessEntityStatus">>>(true),
  recordHistory: fits<Fits<Out<"recordHistory">, Wire<"audit", "recordHistory">>>(true),
  revealAuditEvent: fits<Fits<Out<"revealAuditEvent">, Wire<"audit", "revealAuditEvent">>>(true),
  verifyAuditChain: fits<Fits<Out<"verifyAuditChain">, Wire<"audit", "verifyAuditChain">>>(true),
  addFacilityBlock:
    fits<Fits<Out<"addFacilityBlock">, Wire<"facilities", "addFacilityBlock">>>(true),
  bookFacility: fits<Fits<Out<"bookFacility">, Wire<"facilities", "bookFacility">>>(true),
  cancelSession: fits<Fits<Out<"cancelSession">, Wire<"scheduling", "cancelSession">>>(true),
  createCalendarFeed:
    fits<Fits<Out<"createCalendarFeed">, Wire<"scheduling", "createCalendarFeed">>>(true),
  createCase: fits<Fits<Out<"createCase">, Wire<"commerce", "createCase">>>(true),
  createFacilityBooking:
    fits<Fits<Out<"createFacilityBooking">, Wire<"facilities", "createFacilityBooking">>>(true),
  createLead: fits<Fits<Out<"createLead">, Wire<"people", "createLead">>>(true),
  createPaymentPlan:
    fits<Fits<Out<"createPaymentPlan">, Wire<"commerce", "createPaymentPlan">>>(true),
  enrollAthlete: fits<Fits<Out<"enrollAthlete">, Wire<"people", "enrollAthlete">>>(true),
  facilityDay: fits<Fits<Out<"facilityDay">, Wire<"facilities", "facilityDay">>>(true),
  facilityUtilisation:
    fits<Fits<Out<"facilityUtilisation">, Wire<"facilities", "facilityUtilisation">>>(true),
  importAthletes: fits<Fits<Out<"importAthletes">, Wire<"people", "importAthletes">>>(true),
  issueRefund: fits<Fits<Out<"issueRefund">, Wire<"commerce", "issueRefund">>>(true),
  joinWaitlist: fits<Fits<Out<"joinWaitlist">, Wire<"people", "joinWaitlist">>>(true),
  openCase: fits<Fits<Out<"openCase">, Wire<"commerce", "openCase">>>(true),
  paymentQuote: fits<Fits<Out<"paymentQuote">, Wire<"commerce", "paymentQuote">>>(true),
  previewFacilityBooking:
    fits<Fits<Out<"previewFacilityBooking">, Wire<"facilities", "previewFacilityBooking">>>(true),
  requestRefund: fits<Fits<Out<"requestRefund">, Wire<"commerce", "requestRefund">>>(true),
  requestReturn: fits<Fits<Out<"requestReturn">, Wire<"commerce", "requestReturn">>>(true),
  requestTransfer: fits<Fits<Out<"requestTransfer">, Wire<"people", "requestTransfer">>>(true),
  runWaitlist: fits<Fits<Out<"runWaitlist">, Wire<"people", "runWaitlist">>>(true),
  saveVendor: fits<Fits<Out<"saveVendor">, Wire<"finance", "saveVendor">>>(true),
  submitRegistration:
    fits<Fits<Out<"submitRegistration">, Wire<"people", "submitRegistration">>>(true),
  zatcaPreview: fits<Fits<Out<"zatcaPreview">, Wire<"commerce", "zatcaPreview">>>(true),
  acceptDisputes: fits<Fits<Out<"acceptDisputes">, Wire<"commerce", "acceptDisputes">>>(true),
  addDisputeEvidence:
    fits<Fits<Out<"addDisputeEvidence">, Wire<"commerce", "addDisputeEvidence">>>(true),
  addDocument: fits<Fits<Out<"addDocument">, Wire<"people", "addDocument">>>(true),
  addPaymentMethod: fits<Fits<Out<"addPaymentMethod">, Wire<"commerce", "addPaymentMethod">>>(true),
  adminWallet: fits<Fits<Out<"adminWallet">, Wire<"commerce", "adminWallet">>>(true),
  advanceReturns: fits<Fits<Out<"advanceReturns">, Wire<"commerce", "advanceReturns">>>(true),
  bookTrial: fits<Fits<Out<"bookTrial">, Wire<"people", "bookTrial">>>(true),
  bookableFacilities:
    fits<Fits<Out<"bookableFacilities">, Wire<"facilities", "bookableFacilities">>>(true),
  bulkUpdateAthletes:
    fits<Fits<Out<"bulkUpdateAthletes">, Wire<"people", "bulkUpdateAthletes">>>(true),
  calendarFeeds: fits<Fits<Out<"calendarFeeds">, Wire<"scheduling", "calendarFeeds">>>(true),
  cancelFacilityBooking:
    fits<Fits<Out<"cancelFacilityBooking">, Wire<"facilities", "cancelFacilityBooking">>>(true),
  cancelMyFacilityBooking:
    fits<Fits<Out<"cancelMyFacilityBooking">, Wire<"facilities", "cancelMyFacilityBooking">>>(true),
  cancelPaymentPlans:
    fits<Fits<Out<"cancelPaymentPlans">, Wire<"commerce", "cancelPaymentPlans">>>(true),
  chaseRsvps: fits<Fits<Out<"chaseRsvps">, Wire<"scheduling", "chaseRsvps">>>(true),
  completeTransfer: fits<Fits<Out<"completeTransfer">, Wire<"people", "completeTransfer">>>(true),
  createSessions: fits<Fits<Out<"createSessions">, Wire<"scheduling", "createSessions">>>(true),
  decideExpenses: fits<Fits<Out<"decideExpenses">, Wire<"finance", "decideExpenses">>>(true),
  decideRefunds: fits<Fits<Out<"decideRefunds">, Wire<"commerce", "decideRefunds">>>(true),
  decideRegistration:
    fits<Fits<Out<"decideRegistration">, Wire<"people", "decideRegistration">>>(true),
  decideTransfer: fits<Fits<Out<"decideTransfer">, Wire<"people", "decideTransfer">>>(true),
  endEnrollment: fits<Fits<Out<"endEnrollment">, Wire<"people", "endEnrollment">>>(true),
  extendOffer: fits<Fits<Out<"extendOffer">, Wire<"people", "extendOffer">>>(true),
  family: fits<Fits<Out<"family">, Wire<"people", "family">>>(true),
  familyEnrollment: fits<Fits<Out<"familyEnrollment">, Wire<"people", "familyEnrollment">>>(true),
  logLeadActivity: fits<Fits<Out<"logLeadActivity">, Wire<"people", "logLeadActivity">>>(true),
  messageLeads: fits<Fits<Out<"messageLeads">, Wire<"people", "messageLeads">>>(true),
  moveLead: fits<Fits<Out<"moveLead">, Wire<"people", "moveLead">>>(true),
  moveSession: fits<Fits<Out<"moveSession">, Wire<"scheduling", "moveSession">>>(true),
  payExpenses: fits<Fits<Out<"payExpenses">, Wire<"finance", "payExpenses">>>(true),
  previewSessionDraft:
    fits<Fits<Out<"previewSessionDraft">, Wire<"scheduling", "previewSessionDraft">>>(true),
  previewSessionMove:
    fits<Fits<Out<"previewSessionMove">, Wire<"scheduling", "previewSessionMove">>>(true),
  recordTrial: fits<Fits<Out<"recordTrial">, Wire<"people", "recordTrial">>>(true),
  registrationOptions:
    fits<Fits<Out<"registrationOptions">, Wire<"people", "registrationOptions">>>(true),
  rejectDocument: fits<Fits<Out<"rejectDocument">, Wire<"people", "rejectDocument">>>(true),
  removeFacilityBlock:
    fits<Fits<Out<"removeFacilityBlock">, Wire<"facilities", "removeFacilityBlock">>>(true),
  removeFromWaitlist:
    fits<Fits<Out<"removeFromWaitlist">, Wire<"people", "removeFromWaitlist">>>(true),
  removeGuardianLink:
    fits<Fits<Out<"removeGuardianLink">, Wire<"people", "removeGuardianLink">>>(true),
  replyToCase: fits<Fits<Out<"replyToCase">, Wire<"commerce", "replyToCase">>>(true),
  respondOffer: fits<Fits<Out<"respondOffer">, Wire<"people", "respondOffer">>>(true),
  revokeCalendarFeed:
    fits<Fits<Out<"revokeCalendarFeed">, Wire<"scheduling", "revokeCalendarFeed">>>(true),
  sendOffer: fits<Fits<Out<"sendOffer">, Wire<"people", "sendOffer">>>(true),
  setAthleteStatus: fits<Fits<Out<"setAthleteStatus">, Wire<"people", "setAthleteStatus">>>(true),
  setConsents: fits<Fits<Out<"setConsents">, Wire<"people", "setConsents">>>(true),
  setDiscountsActive:
    fits<Fits<Out<"setDiscountsActive">, Wire<"commerce", "setDiscountsActive">>>(true),
  setGuardianPreferences:
    fits<Fits<Out<"setGuardianPreferences">, Wire<"people", "setGuardianPreferences">>>(true),
  submitDisputeEvidence:
    fits<Fits<Out<"submitDisputeEvidence">, Wire<"commerce", "submitDisputeEvidence">>>(true),
  transitionOrders: fits<Fits<Out<"transitionOrders">, Wire<"commerce", "transitionOrders">>>(true),
  updateAthlete: fits<Fits<Out<"updateAthlete">, Wire<"people", "updateAthlete">>>(true),
  updateCase: fits<Fits<Out<"updateCase">, Wire<"commerce", "updateCase">>>(true),
  updateDocument: fits<Fits<Out<"updateDocument">, Wire<"people", "updateDocument">>>(true),
  updateFacility: fits<Fits<Out<"updateFacility">, Wire<"facilities", "updateFacility">>>(true),
  updateLead: fits<Fits<Out<"updateLead">, Wire<"people", "updateLead">>>(true),
  upsertDiscount: fits<Fits<Out<"upsertDiscount">, Wire<"commerce", "upsertDiscount">>>(true),
  upsertGuardianLink:
    fits<Fits<Out<"upsertGuardianLink">, Wire<"people", "upsertGuardianLink">>>(true),
  verifyDocument: fits<Fits<Out<"verifyDocument">, Wire<"people", "verifyDocument">>>(true),
  wallet: fits<Fits<Out<"wallet">, Wire<"commerce", "wallet">>>(true),
  withdrawOffer: fits<Fits<Out<"withdrawOffer">, Wire<"people", "withdrawOffer">>>(true),
} as const;
