import type { AcademorixClient } from "../client";
import type Client from "../generated/encore-client";

/*
 * Type-level drift check for `HTTP_ROUTES` (runs in `pnpm typecheck`, like the backend's
 * `services/platform/service-kit/__tests__/contracts.test.ts`): every http-backed method's contract result must fit the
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
  myOrganizations:
    fits<
      Fits<
        ElementOf<Out<"myOrganizations">>,
        Wire<"tenancy", "myOrganizations">["organizations"][number]
      >
    >(true),
  organizationHome: fits<Fits<Out<"organizationHome">, Wire<"tenancy", "organizationHome">>>(true),
  endOrganizationSessions:
    fits<Fits<Out<"endOrganizationSessions">, Wire<"tenancy", "endOrganizationSessions">>>(true),
  myRealms:
    fits<Fits<ElementOf<Out<"myRealms">>, Wire<"tenancy", "myRealms">["realms"][number]>>(true),
  organizationBilling:
    fits<Fits<Out<"organizationBilling">, Wire<"tenancy", "organizationBilling">>>(true),
  organizationMap: fits<Fits<Out<"organizationMap">, Wire<"tenancy", "organizationMap">>>(true),
  organizationMembers:
    fits<
      Fits<
        ElementOf<Out<"organizationMembers">>,
        Wire<"tenancy", "organizationMembersList">["members"][number]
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
  saveMyProfile: fits<Serves<Wire<"identity", "saveMyProfile">, Out<"saveMyProfile">>>(true),
  oauthConsent: fits<Serves<Wire<"identity", "oauthConsent">, Out<"oauthConsent">>>(true),
  approvalLinkView:
    fits<Serves<Wire<"assistant", "approvalLinkView">, Out<"approvalLinkView">>>(true),
  approvalLinkPress:
    fits<Serves<Wire<"assistant", "approvalLinkPress">, Out<"approvalLinkPress">>>(true),
  morningBrief: fits<Fits<Out<"morningBrief">, Wire<"assistant", "morningBrief">>>(true),
  setMorningBrief: fits<Fits<Out<"setMorningBrief">, Wire<"assistant", "setMorningBrief">>>(true),
  stopMorningBrief:
    fits<Serves<Wire<"assistant", "stopMorningBrief">, Out<"stopMorningBrief">>>(true),
  oauthDecision: fits<Serves<Wire<"identity", "oauthDecision">, Out<"oauthDecision">>>(true),
  oauthGrants: fits<Serves<Wire<"identity", "oauthGrants">, Out<"oauthGrants">>>(true),
  revokeOAuthGrant:
    fits<Serves<Wire<"identity", "revokeOAuthGrant">, Out<"revokeOAuthGrant">>>(true),
  saveMyAvatar: fits<Serves<Wire<"identity", "saveMyAvatar">, Out<"saveMyAvatar">>>(true),
  confirmSecondFactor: fits<Serves<Wire<"identity", "stepUp">, Out<"confirmSecondFactor">>>(true),
  sessionLock: fits<Serves<Wire<"identity", "mySessionLock">, Out<"sessionLock">>>(true),
  lockSession: fits<Serves<Wire<"identity", "lockMySession">, Out<"lockSession">>>(true),
  confirmSecondFactorWithPasskey:
    fits<Serves<Wire<"identity", "passkeyStepUpVerify">, Out<"confirmSecondFactorWithPasskey">>>(
      true,
    ),
  // ACA-2765: the value-free passkey failure report; ACA-2707: operator recovery.
  reportPasskeyFailure:
    fits<Serves<Wire<"identity", "reportPasskeyClientFailure">, Out<"reportPasskeyFailure">>>(true),
  myOperatorRecovery:
    fits<Serves<Wire<"identity", "myOperatorRecovery">, Out<"myOperatorRecovery">>>(true),
  requestOperatorRecovery:
    fits<Serves<Wire<"identity", "requestOperatorRecovery">, Out<"requestOperatorRecovery">>>(true),
  startMemberRecovery:
    fits<Serves<Wire<"identity", "startMemberRecovery">, Out<"startMemberRecovery">>>(true),
  verifyMemberRecovery:
    fits<Serves<Wire<"identity", "verifyMemberRecovery">, Out<"verifyMemberRecovery">>>(true),
  memberRecoveryStatus:
    fits<Serves<Wire<"identity", "memberRecoveryStatus">, Out<"memberRecoveryStatus">>>(true),
  cancelMemberRecovery:
    fits<Serves<Wire<"identity", "cancelMemberRecovery">, Out<"cancelMemberRecovery">>>(true),
  operatorRecoveryRequests:
    fits<
      Serves<
        Wire<"support", "operatorRecoveryRequests">["requests"][number],
        ElementOf<Out<"operatorRecoveryRequests">>
      >
    >(true),
  decideOperatorRecovery:
    fits<Serves<Wire<"support", "decideOperatorRecovery">, Out<"decideOperatorRecovery">>>(true),
  // ACA-2707 wave 0: withdrawing a recovery request and "Reset second step" (two operators).
  cancelMyOperatorRecovery:
    fits<Serves<Wire<"identity", "cancelMyOperatorRecovery">, Out<"cancelMyOperatorRecovery">>>(
      true,
    ),
  resetOperatorFactor:
    fits<Serves<Wire<"support", "resetOperatorFactor">, Out<"resetOperatorFactor">>>(true),
  operatorFactorResets:
    fits<
      Serves<
        Wire<"support", "operatorFactorResets">["requests"][number],
        ElementOf<Out<"operatorFactorResets">>
      >
    >(true),
  decideOperatorFactorReset:
    fits<Serves<Wire<"support", "decideOperatorFactorReset">, Out<"decideOperatorFactorReset">>>(
      true,
    ),
  switchTenant: fits<Fits<Out<"switchTenant">, Wire<"identity", "switchTenant">>>(true),
  requestAccountDeletion:
    fits<Fits<Out<"requestAccountDeletion">, Wire<"identity", "requestDeletion">>>(true),
  saveScopeNode: fits<Fits<Out<"saveScopeNode">, Wire<"tenancy", "saveScopeNode">>>(true),
  setScopeLevels: fits<Fits<Out<"setScopeLevels">, Wire<"tenancy", "setScopeLevels">>>(true),
  academyClosure: fits<Fits<Out<"academyClosure">, Wire<"tenancy", "closureStatus">>>(true),
  closureCertificate:
    fits<Fits<Out<"closureCertificate">, Wire<"tenancy", "closureCertificate">>>(true),
  closeAcademy: fits<Fits<Out<"closeAcademy">, Wire<"tenancy", "closeAcademy">>>(true),
  cancelAcademyClosure:
    fits<Fits<Out<"cancelAcademyClosure">, Wire<"tenancy", "cancelClosing">>>(true),
  account: fits<Fits<Out<"account">, Wire<"tenancy", "account">>>(true),
  createBusinessEntity:
    fits<Fits<Out<"createBusinessEntity">, Wire<"tenancy", "createBusinessEntity">>>(true),
  updateBusinessEntity:
    fits<Fits<Out<"updateBusinessEntity">, Wire<"tenancy", "updateBusinessEntity">>>(true),
  setBusinessEntityStatus:
    fits<Fits<Out<"setBusinessEntityStatus">, Wire<"tenancy", "setBusinessEntityStatus">>>(true),
  entityDocumentUrl:
    fits<Fits<Out<"entityDocumentUrl">, Wire<"tenancy", "entityDocumentUrl">>>(true),
  requestEntityVerification:
    fits<Fits<Out<"requestEntityVerification">, Wire<"tenancy", "requestEntityVerification">>>(
      true,
    ),
  recordHistory: fits<Fits<Out<"recordHistory">, Wire<"audit", "recordHistory">>>(true),
  revealAuditEvent: fits<Fits<Out<"revealAuditEvent">, Wire<"audit", "revealAuditEvent">>>(true),
  verifyAuditChain: fits<Fits<Out<"verifyAuditChain">, Wire<"audit", "verifyAuditChain">>>(true),
  auditSummary: fits<Fits<Out<"auditSummary">, Wire<"audit", "auditSummary">>>(true),
  aiActivity: fits<Fits<Out<"aiActivity">, Wire<"audit", "aiActivity">>>(true),
  myAiActivity: fits<Fits<Out<"myAiActivity">, Wire<"audit", "myAiActivity">>>(true),
  exportAiActivity: fits<Fits<Out<"exportAiActivity">, Wire<"audit", "exportAiActivity">>>(true),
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
  setEnrollmentCustomAttributes:
    fits<
      Fits<Out<"setEnrollmentCustomAttributes">, Wire<"people", "setEnrollmentCustomAttributes">>
    >(true),
  venues: fits<Fits<Out<"venues">, Wire<"facilities", "venues">>>(true),
  venueModel: fits<Fits<Out<"venueModel">, Wire<"facilities", "venueModel">>>(true),
  venueVersions: fits<Fits<Out<"venueVersions">, Wire<"facilities", "venueVersions">>>(true),
  venueTour: fits<Fits<Out<"venueTour">, Wire<"facilities", "venueTour">>>(true),
  handoverDraft: fits<Fits<Out<"handoverDraft">, Wire<"workforce", "handoverDraft">>>(true),
  sendHandover: fits<Fits<Out<"sendHandover">, Wire<"workforce", "sendHandover">>>(true),
  handovers: fits<Fits<Out<"handovers">, Wire<"workforce", "listHandovers">>>(true),
  readHandover: fits<Fits<Out<"readHandover">, Wire<"workforce", "readHandover">>>(true),
  myTraining: fits<Fits<Out<"myTraining">, Wire<"safety", "myTraining">>>(true),
  trainingHoursBoard:
    fits<Fits<Out<"trainingHoursBoard">, Wire<"safety", "trainingHoursBoard">>>(true),
  credentialTraining:
    fits<Fits<Out<"credentialTraining">, Wire<"safety", "credentialTraining">>>(true),
  logTraining: fits<Fits<Out<"logTraining">, Wire<"safety", "logTraining">>>(true),
  setTrainingTarget:
    fits<Fits<Out<"setTrainingTarget">, Wire<"safety", "setTrainingTarget">>>(true),
  mileagePolicy: fits<Fits<Out<"mileagePolicy">, Wire<"finance", "mileagePolicy">>>(true),
  setMileagePolicy: fits<Fits<Out<"setMileagePolicy">, Wire<"finance", "setMileagePolicy">>>(true),
  mileageClaim: fits<Fits<Out<"mileageClaim">, Wire<"finance", "mileageClaim">>>(true),
  setVenueTour: fits<Fits<Out<"setVenueTour">, Wire<"facilities", "setVenueTour">>>(true),
  venueCameraPlan: fits<Fits<Out<"venueCameraPlan">, Wire<"facilities", "venueCameraPlan">>>(true),
  addPlannedCamera:
    fits<Fits<Out<"addPlannedCamera">, Wire<"facilities", "addPlannedCamera">>>(true),
  updatePlannedCamera:
    fits<Fits<Out<"updatePlannedCamera">, Wire<"facilities", "updatePlannedCamera">>>(true),
  removePlannedCamera:
    fits<Fits<Out<"removePlannedCamera">, Wire<"facilities", "removePlannedCamera">>>(true),
  venueImagery: fits<Fits<Out<"venueImagery">, Wire<"facilities", "venueImagery">>>(true),
  venueLive: fits<Fits<Out<"venueLive">, Wire<"facilities", "venueLive">>>(true),
  saveVenueDraft: fits<Fits<Out<"saveVenueDraft">, Wire<"facilities", "saveVenueDraft">>>(true),
  publishVenue: fits<Fits<Out<"publishVenue">, Wire<"facilities", "publishVenue">>>(true),
  restoreVenueVersion:
    fits<Fits<Out<"restoreVenueVersion">, Wire<"facilities", "restoreVenueVersion">>>(true),
  draftVenueFromText:
    fits<Fits<Out<"draftVenueFromText">, Wire<"facilities", "draftVenueFromText">>>(true),
  facilityDay: fits<Fits<Out<"facilityDay">, Wire<"facilities", "facilityDay">>>(true),
  facilityUtilisation:
    fits<Fits<Out<"facilityUtilisation">, Wire<"facilities", "facilityUtilisation">>>(true),
  importAthletes: fits<Fits<Out<"importAthletes">, Wire<"people", "importAthletes">>>(true),
  importGuardians: fits<Fits<Out<"importGuardians">, Wire<"people", "importGuardians">>>(true),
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
  invoicePdf: fits<Fits<Out<"invoicePdf">, Wire<"commerce", "invoicePdf">>>(true),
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
  suspendGuardianLink:
    fits<Fits<Out<"suspendGuardianLink">, Wire<"people", "suspendGuardianLink">>>(true),
  reactivateGuardianLink:
    fits<Fits<Out<"reactivateGuardianLink">, Wire<"people", "reactivateGuardianLink">>>(true),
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
  saveAthleteAvatar:
    fits<Serves<Wire<"people", "saveAthleteAvatar">, Out<"saveAthleteAvatar">>>(true),
  updateCase: fits<Fits<Out<"updateCase">, Wire<"commerce", "updateCase">>>(true),
  updateDocument: fits<Fits<Out<"updateDocument">, Wire<"people", "updateDocument">>>(true),
  updateFacility: fits<Fits<Out<"updateFacility">, Wire<"facilities", "updateFacility">>>(true),
  // Recurring hires and deposits (row 2.34).
  facilityHireSeries:
    fits<
      Fits<
        ElementOf<Out<"facilityHireSeries">>,
        Wire<"facilities", "facilityHireSeries">["items"][number]
      >
    >(true),
  previewFacilityHireSeries:
    fits<Fits<Out<"previewFacilityHireSeries">, Wire<"facilities", "previewFacilityHireSeries">>>(
      true,
    ),
  createFacilityHireSeries:
    fits<Fits<Out<"createFacilityHireSeries">, Wire<"facilities", "createFacilityHireSeries">>>(
      true,
    ),
  skipFacilityHireOccurrence:
    fits<Fits<Out<"skipFacilityHireOccurrence">, Wire<"facilities", "skipFacilityHireOccurrence">>>(
      true,
    ),
  cancelFacilityHireSeries:
    fits<Fits<Out<"cancelFacilityHireSeries">, Wire<"facilities", "cancelFacilityHireSeries">>>(
      true,
    ),
  settleFacilityDeposit:
    fits<Fits<Out<"settleFacilityDeposit">, Wire<"facilities", "settleFacilityDeposit">>>(true),
  updateLead: fits<Fits<Out<"updateLead">, Wire<"people", "updateLead">>>(true),
  upsertDiscount: fits<Fits<Out<"upsertDiscount">, Wire<"commerce", "upsertDiscount">>>(true),
  upsertGuardianLink:
    fits<Fits<Out<"upsertGuardianLink">, Wire<"people", "upsertGuardianLink">>>(true),
  archiveDocument: fits<Fits<Out<"archiveDocument">, Wire<"people", "archiveDocument">>>(true),
  replaceDocument: fits<Fits<Out<"replaceDocument">, Wire<"people", "replaceDocument">>>(true),
  deleteDocument: fits<Fits<Out<"deleteDocument">, Wire<"people", "deleteDocument">>>(true),
  verifyDocument: fits<Fits<Out<"verifyDocument">, Wire<"people", "verifyDocument">>>(true),
  wallet: fits<Fits<Out<"wallet">, Wire<"commerce", "wallet">>>(true),
  withdrawOffer: fits<Fits<Out<"withdrawOffer">, Wire<"people", "withdrawOffer">>>(true),
  // goals (services/academorix/development)
  athleteGoals: fits<Fits<Out<"athleteGoals">, Wire<"development", "athleteGoals">>>(true),
  goal: fits<Fits<Out<"goal">, Wire<"development", "goal">>>(true),
  goalOptions: fits<Fits<Out<"goalOptions">, Wire<"development", "goalOptions">>>(true),
  teamGoals: fits<Fits<Out<"teamGoals">, Wire<"development", "teamGoals">>>(true),
  createGoal: fits<Fits<Out<"createGoal">, Wire<"development", "createGoal">>>(true),
  decideGoal: fits<Fits<Out<"decideGoal">, Wire<"development", "decideGoal">>>(true),
  checkInGoal: fits<Fits<Out<"checkInGoal">, Wire<"development", "checkInGoal">>>(true),
  cheerGoal: fits<Fits<Out<"cheerGoal">, Wire<"development", "cheerGoal">>>(true),
  confirmMilestone:
    fits<Fits<Out<"confirmMilestone">, Wire<"development", "confirmMilestone">>>(true),
  extendGoal: fits<Fits<Out<"extendGoal">, Wire<"development", "extendGoal">>>(true),
  dropGoal: fits<Fits<Out<"dropGoal">, Wire<"development", "dropGoal">>>(true),
  goalSettings: fits<Fits<Out<"goalSettings">, Wire<"development", "goalSettings">>>(true),
  saveGoalSettings:
    fits<Fits<Out<"saveGoalSettings">, Wire<"development", "saveGoalSettings">>>(true),
  createShareLink: fits<Fits<Out<"createShareLink">, Wire<"development", "createShareLink">>>(true),
  revokeShareLink:
    fits<Fits<Out<"revokeShareLink">, Wire<"development", "revokeShareLinkByBody">>>(true),
  publicShare:
    fits<Fits<Out<"publicShare">, Wire<"development", "publicShareView">["snapshot"]>>(true),
} as const;

/*
 * The other direction, for the core-flow routes (session, athletes, households, schedule,
 * attendance): the route casts the WIRE to the contract, so what must hold is "the wire has
 * every contract field, with a value the contract (branded ids / literal unions widened to
 * string) accepts". Extra wire fields (`version`, `canTake`, …) are fine. `Fits` above only
 * proves the reverse (a wire missing a field still passes it). Composed routes check the
 * composition they build (e.g. `event` = scheduling's detail + attendance's register).
 */
type ConsentKey = "photo" | "medical" | "transport";
/** Records keyed by every consent kind travel as `Record<string, …>` (all kinds always present). */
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
            ? [keyof T] extends [ConsentKey]
              ? Record<string, Widen<T[keyof T]>>
              : { [K in keyof T]: Widen<T[K]> }
            : T;
type Serves<W, C> = [W] extends [Widen<C>] ? true : false;
type EventSummaryWire = Wire<"scheduling", "events">["items"][number];
type SheetWire = Wire<"attendance", "attendance">;

export const ROUTE_SERVES = {
  // `activeTenantId` is null on a fresh session — the route enters the first academy first.
  me: fits<
    Serves<Omit<Wire<"identity", "me">, "activeTenantId"> & { activeTenantId: string }, Out<"me">>
  >(true),
  adminAthletePage: fits<Serves<Wire<"people", "listAthletes">, Out<"adminAthletePage">>>(true),
  adminAthletes: fits<Serves<Wire<"people", "listAthletes">["items"], Out<"adminAthletes">>>(true),
  adminAthlete: fits<Serves<Wire<"people", "getAthlete">, Out<"adminAthlete">>>(true),
  athleteTimeline:
    fits<Serves<Wire<"people", "athleteTimeline">["entries"], Out<"athleteTimeline">>>(true),
  athlete: fits<
    Serves<
      Omit<Wire<"people", "athleteProfile">, "viewer"> & {
        attendanceRate: number | null;
        recent: (EventSummaryWire & { attendance: SheetWire["marks"][number]["status"] | null })[];
        canEditAttributes: boolean;
      },
      Out<"athlete">
    >
  >(true),
  adminHouseholds: fits<Serves<Wire<"people", "households">, Out<"adminHouseholds">>>(true),
  createAthlete: fits<Serves<Wire<"people", "createAthlete">, Out<"createAthlete">>>(true),
  quickAddAthlete: fits<Serves<Wire<"people", "quickAddAthlete">, Out<"quickAddAthlete">>>(true),
  adminTransfers:
    fits<Serves<Wire<"people", "listTransfers">["transfers"], Out<"adminTransfers">>>(true),
  adminEligibilityPreview:
    fits<Serves<Wire<"people", "eligibilityPreview">, Out<"adminEligibilityPreview">>>(true),
  adminTransferPreview:
    fits<Serves<Wire<"people", "transferPreview">, Out<"adminTransferPreview">>>(true),
  adminDisputes:
    fits<Serves<Wire<"commerce", "adminDisputes">["disputes"], Out<"adminDisputes">>>(true),
  adminCases: fits<Serves<Wire<"commerce", "adminCases">["cases"], Out<"adminCases">>>(true),
  myCases: fits<Serves<Wire<"commerce", "myCases">["cases"], Out<"myCases">>>(true),
  adminPaymentPlans:
    fits<Serves<Wire<"commerce", "adminPaymentPlans">["plans"], Out<"adminPaymentPlans">>>(true),
  createCase: fits<Serves<Wire<"commerce", "createCase">, Out<"createCase">>>(true),
  updateCase: fits<Serves<Wire<"commerce", "updateCase">, Out<"updateCase">>>(true),
  deskSavedCards: fits<Serves<Wire<"commerce", "deskSavedCards">, Out<"deskSavedCards">>>(true),
  terminalStatus: fits<Serves<Wire<"commerce", "terminalStatus">, Out<"terminalStatus">>>(true),
  setTerminalLocation:
    fits<Serves<Wire<"commerce", "setTerminalLocation">, Out<"setTerminalLocation">>>(true),
  terminalConnectionToken:
    fits<Serves<Wire<"commerce", "terminalConnectionToken">, Out<"terminalConnectionToken">>>(true),
  startTerminalPayment:
    fits<Serves<Wire<"commerce", "startTerminalPayment">, Out<"startTerminalPayment">>>(true),
  createInvoicePaymentLink:
    fits<Serves<Wire<"commerce", "createInvoicePaymentLink">, Out<"createInvoicePaymentLink">>>(
      true,
    ),
  createMyInvoicePayLink:
    fits<Serves<Wire<"commerce", "createMyInvoicePayLink">, Out<"createMyInvoicePayLink">>>(true),
  openCase: fits<Serves<Wire<"commerce", "openCase">, Out<"openCase">>>(true),
  replyToCase: fits<Serves<Wire<"commerce", "replyToCase">, Out<"replyToCase">>>(true),
  addDisputeEvidence:
    fits<Serves<Wire<"commerce", "addDisputeEvidence">, Out<"addDisputeEvidence">>>(true),
  submitDisputeEvidence:
    fits<Serves<Wire<"commerce", "submitDisputeEvidence">, Out<"submitDisputeEvidence">>>(true),
  createPaymentPlan:
    fits<Serves<Wire<"commerce", "createPaymentPlan">, Out<"createPaymentPlan">>>(true),
  zatcaPreview: fits<Serves<Wire<"commerce", "zatcaPreview">, Out<"zatcaPreview">>>(true),
  invoicePdf: fits<Serves<Wire<"commerce", "invoicePdf">, Out<"invoicePdf">>>(true),
  adminPlans: fits<Serves<Wire<"commerce", "membershipPlans">["plans"], Out<"adminPlans">>>(true),
  upsertPlan: fits<Serves<Wire<"commerce", "upsertPlan">, Out<"upsertPlan">>>(true),
  adminLeads: fits<Serves<Wire<"people", "leadBoard">, Out<"adminLeads">>>(true),
  adminLead: fits<Serves<Wire<"people", "getLead">, Out<"adminLead">>>(true),
  adminRegistrations:
    fits<Serves<Wire<"people", "listRegistrations">["registrations"], Out<"adminRegistrations">>>(
      true,
    ),
  adminRegistration:
    fits<Serves<Wire<"people", "getRegistration">, Out<"adminRegistration">>>(true),
  adminWaitlist: fits<Serves<Wire<"people", "waitlistBoard">, Out<"adminWaitlist">>>(true),
  adminOffers: fits<Serves<Wire<"people", "listOffers">["offers"], Out<"adminOffers">>>(true),
  trialSessions:
    fits<Serves<Wire<"people", "trialSessions">["sessions"], Out<"trialSessions">>>(true),
  events: fits<Serves<EventSummaryWire[], Out<"events">>>(true),
  coachToday: fits<
    Serves<
      {
        today: EventSummaryWire[];
        upcoming: EventSummaryWire[];
        attendanceDue: EventSummaryWire[];
        pendingRsvps: number;
      },
      Out<"coachToday">
    >
  >(true),
  adminEvents: fits<Serves<EventSummaryWire[], Out<"adminEvents">>>(true),
  event:
    fits<Serves<Wire<"scheduling", "event"> & { attendance: SheetWire | null }, Out<"event">>>(
      true,
    ),
  respondRsvp: fits<Serves<Wire<"scheduling", "respondRsvp">, Out<"respondRsvp">>>(true),
  cancelEvent: fits<Serves<Wire<"scheduling", "event">["event"], Out<"cancelEvent">>>(true),
  scheduleBoard: fits<Serves<Wire<"scheduling", "scheduleBoard">, Out<"scheduleBoard">>>(true),
  attendance: fits<Serves<SheetWire, Out<"attendance">>>(true),
  myRegistersToday:
    fits<Serves<Wire<"attendance", "myRegistersToday">["registers"], Out<"myRegistersToday">>>(
      true,
    ),
  saveAttendance: fits<Serves<Wire<"attendance", "saveAttendance">, Out<"saveAttendance">>>(true),
  markAttendance: fits<Serves<Wire<"attendance", "markAthlete">, Out<"markAttendance">>>(true),
  lockAttendance: fits<Serves<Wire<"attendance", "lockAttendance">, Out<"lockAttendance">>>(true),
  correctAttendanceMark:
    fits<Serves<Wire<"attendance", "correctMark">, Out<"correctAttendanceMark">>>(true),
  rejectAttendance:
    fits<Serves<Wire<"attendance", "rejectAttendance">, Out<"rejectAttendance">>>(true),
  scopeSettings:
    fits<Serves<Wire<"tenancy", "scopeSettings">["values"], Out<"scopeSettings">>>(true),
  saveScopeSettings:
    fits<Serves<Wire<"tenancy", "saveScopeSettings">["values"], Out<"saveScopeSettings">>>(true),
  renameAccount: fits<Serves<Wire<"tenancy", "renameAccount">, Out<"renameAccount">>>(true),
  // theming (spec 043)
  tenantTheme: fits<Serves<Wire<"tenancy", "tenantTheme">, Out<"tenantTheme">>>(true),
  saveTenantTheme: fits<Serves<Wire<"tenancy", "saveTenantTheme">, Out<"saveTenantTheme">>>(true),
  brandImportPreview:
    fits<Serves<Wire<"tenancy", "brandImportPreview">, Out<"brandImportPreview">>>(true),
  brandImportLogo: fits<Serves<Wire<"tenancy", "brandImportLogo">, Out<"brandImportLogo">>>(true),
  myAppearance: fits<Serves<Wire<"identity", "myAppearance">, Out<"myAppearance">>>(true),
  mySecurity: fits<Serves<Wire<"identity", "mySecurity">, Out<"mySecurity">>>(true),
  mySignInHistory: fits<Serves<Wire<"identity", "mySignInHistory">, Out<"mySignInHistory">>>(true),
  policies: fits<Serves<Wire<"tenancy", "policies">, Out<"policies">>>(true),
  policyVersions:
    fits<Serves<Wire<"tenancy", "policyVersions">["versions"], Out<"policyVersions">>>(true),
  savePolicyDraft: fits<Serves<Wire<"tenancy", "savePolicyDraft">, Out<"savePolicyDraft">>>(true),
  startPolicyFromStarter:
    fits<Serves<Wire<"tenancy", "startPolicyFromStarter">, Out<"startPolicyFromStarter">>>(true),
  publishPolicy: fits<Serves<Wire<"tenancy", "publishPolicy">, Out<"publishPolicy">>>(true),
  academySignIns: fits<Serves<Wire<"identity", "academySignIns">, Out<"academySignIns">>>(true),
  resetStaffSecondStep:
    fits<Serves<Wire<"identity", "resetStaffSecondStep">, Out<"resetStaffSecondStep">>>(true),
  changeMyPassword:
    fits<Serves<Wire<"identity", "changeMyPassword">, Out<"changeMyPassword">>>(true),
  myEmailChange: fits<Serves<Wire<"identity", "myEmailChange">, Out<"myEmailChange">>>(true),
  changeMyEmail: fits<Serves<Wire<"identity", "changeMyEmail">, Out<"changeMyEmail">>>(true),
  confirmMyEmail: fits<Serves<Wire<"identity", "confirmMyEmail">, Out<"confirmMyEmail">>>(true),
  cancelMyEmailChange:
    fits<Serves<Wire<"identity", "cancelMyEmailChange">, Out<"cancelMyEmailChange">>>(true),
  undoEmailChange: fits<Serves<Wire<"identity", "undoEmailChange">, Out<"undoEmailChange">>>(true),
  proposeStaffEmail:
    fits<Serves<Wire<"identity", "proposeStaffEmail">, Out<"proposeStaffEmail">>>(true),
  staffEmailProposal:
    fits<Serves<Wire<"identity", "staffEmailProposal">, Out<"staffEmailProposal">>>(true),
  withdrawStaffEmailProposal:
    fits<Serves<Wire<"identity", "withdrawStaffEmailProposal">, Out<"withdrawStaffEmailProposal">>>(
      true,
    ),
  trustThisDevice: fits<Serves<Wire<"identity", "trustThisDevice">, Out<"trustThisDevice">>>(true),
  myTrustedDevices:
    fits<Serves<Wire<"identity", "myTrustedDevices">, Out<"myTrustedDevices">>>(true),
  forgetMyTrustedDevice:
    fits<Serves<Wire<"identity", "forgetMyTrustedDevice">, Out<"forgetMyTrustedDevice">>>(true),
  forgetMyTrustedDevices:
    fits<Serves<Wire<"identity", "forgetMyTrustedDevices">, Out<"forgetMyTrustedDevices">>>(true),
  verificationBadges: fits<Serves<Wire<"verification", "badges">, Out<"verificationBadges">>>(true),
  submitOcrJob: fits<Serves<Wire<"ocr", "submitJob">, Out<"submitOcrJob">>>(true),
  ocrJob: fits<Serves<Wire<"ocr", "getJob">, Out<"ocrJob">>>(true),
  editOcrField: fits<Serves<Wire<"ocr", "editField">, Out<"editOcrField">>>(true),
  confirmOcrJob: fits<Serves<Wire<"ocr", "confirmJob">, Out<"confirmOcrJob">>>(true),
  discardOcrJob: fits<Serves<Wire<"ocr", "discardJob">, Out<"discardOcrJob">>>(true),
  retryOcrJob: fits<Serves<Wire<"ocr", "retryJob">, Out<"retryOcrJob">>>(true),
  businessVerification:
    fits<Serves<Wire<"verification", "getBusinessCase">, Out<"businessVerification">>>(true),
  notificationsWorkflowRuns:
    fits<Serves<Wire<"notifications", "workflowRuns">, Out<"notificationsWorkflowRuns">>>(true),
  notificationsWorkflowRun:
    fits<Serves<Wire<"notifications", "workflowRun">, Out<"notificationsWorkflowRun">>>(true),
  cancelNotificationsWorkflowRun:
    fits<Serves<Wire<"notifications", "cancelWorkflowRun">, Out<"cancelNotificationsWorkflowRun">>>(
      true,
    ),
  tenancyWorkflowRuns:
    fits<Serves<Wire<"tenancy", "workflowRuns">, Out<"tenancyWorkflowRuns">>>(true),
  tenancyWorkflowRun: fits<Serves<Wire<"tenancy", "workflowRun">, Out<"tenancyWorkflowRun">>>(true),
  cancelTenancyWorkflowRun:
    fits<Serves<Wire<"tenancy", "cancelWorkflowRun">, Out<"cancelTenancyWorkflowRun">>>(true),
  myVerificationChecks:
    fits<Serves<Wire<"verification", "myCases">, Out<"myVerificationChecks">>>(true),
  addBusinessVerificationParty:
    fits<Serves<Wire<"verification", "addBusinessParty">, Out<"addBusinessVerificationParty">>>(
      true,
    ),
  linkBusinessVerificationParty:
    fits<Serves<Wire<"verification", "linkBusinessParty">, Out<"linkBusinessVerificationParty">>>(
      true,
    ),
  appealVerificationCase:
    fits<Serves<Wire<"verification", "appealCase">, Out<"appealVerificationCase">>>(true),
  verificationUsage:
    fits<Serves<Wire<"verification", "reviewUsage">, Out<"verificationUsage">>>(true),
  verificationReviewCase:
    fits<Serves<Wire<"verification", "reviewCase">, Out<"verificationReviewCase">>>(true),
  decideVerificationCase:
    fits<Serves<Wire<"verification", "decideCase">, Out<"decideVerificationCase">>>(true),
  academyRequirements:
    fits<Serves<Wire<"verification", "listRequirements">, Out<"academyRequirements">>>(true),
  submitRequirement:
    fits<Serves<Wire<"verification", "submitRequirement">, Out<"submitRequirement">>>(true),
  requirementQueue:
    fits<Serves<Wire<"verification", "requirementQueue">, Out<"requirementQueue">>>(true),
  requirementReview:
    fits<Serves<Wire<"verification", "requirementReview">, Out<"requirementReview">>>(true),
  openRequirementDocument:
    fits<Serves<Wire<"verification", "openRequirementDocument">, Out<"openRequirementDocument">>>(
      true,
    ),
  requirementOpenings:
    fits<Serves<Wire<"verification", "requirementOpenings">, Out<"requirementOpenings">>>(true),
  revealRequirementReference:
    fits<
      Serves<Wire<"verification", "revealRequirementReference">, Out<"revealRequirementReference">>
    >(true),
  decideRequirement:
    fits<Serves<Wire<"verification", "decideRequirementReview">, Out<"decideRequirement">>>(true),
  decidedRequirements:
    fits<Serves<Wire<"verification", "decidedRequirements">, Out<"decidedRequirements">>>(true),
  askRequirement: fits<Serves<Wire<"verification", "askRequirement">, Out<"askRequirement">>>(true),
  saveMyAppearance:
    fits<Serves<Wire<"identity", "saveMyAppearance">, Out<"saveMyAppearance">>>(true),
  switchTenant: fits<Serves<Wire<"identity", "switchTenant">, Out<"switchTenant">>>(true),
  requestAccountDeletion:
    fits<Serves<Wire<"identity", "requestDeletion">, Out<"requestAccountDeletion">>>(true),
  dataExportStatus:
    fits<Serves<Wire<"identity", "dataExportStatus">, Out<"dataExportStatus">>>(true),
  requestDataExport:
    fits<Serves<Wire<"identity", "requestDataExport">, Out<"requestDataExport">>>(true),
  // goals (services/academorix/development)
  athleteGoals: fits<Serves<Wire<"development", "athleteGoals">, Out<"athleteGoals">>>(true),
  goal: fits<Serves<Wire<"development", "goal">, Out<"goal">>>(true),
  goalOptions: fits<Serves<Wire<"development", "goalOptions">, Out<"goalOptions">>>(true),
  teamGoals: fits<Serves<Wire<"development", "teamGoals">, Out<"teamGoals">>>(true),
  createGoal: fits<Serves<Wire<"development", "createGoal">, Out<"createGoal">>>(true),
  decideGoal: fits<Serves<Wire<"development", "decideGoal">, Out<"decideGoal">>>(true),
  checkInGoal: fits<Serves<Wire<"development", "checkInGoal">, Out<"checkInGoal">>>(true),
  cheerGoal: fits<Serves<Wire<"development", "cheerGoal">, Out<"cheerGoal">>>(true),
  confirmMilestone:
    fits<Serves<Wire<"development", "confirmMilestone">, Out<"confirmMilestone">>>(true),
  extendGoal: fits<Serves<Wire<"development", "extendGoal">, Out<"extendGoal">>>(true),
  dropGoal: fits<Serves<Wire<"development", "dropGoal">, Out<"dropGoal">>>(true),
  goalSettings: fits<Serves<Wire<"development", "goalSettings">, Out<"goalSettings">>>(true),
  saveGoalSettings:
    fits<Serves<Wire<"development", "saveGoalSettings">, Out<"saveGoalSettings">>>(true),
  createShareLink:
    fits<Serves<Wire<"development", "createShareLink">, Out<"createShareLink">>>(true),
  publicShare:
    fits<Serves<Wire<"development", "publicShareView">["snapshot"], Out<"publicShare">>>(true),
} as const;
