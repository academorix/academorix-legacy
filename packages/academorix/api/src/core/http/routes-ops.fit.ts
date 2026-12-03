import type {
  AnnouncementPersona,
  DeliveryStatus,
  NotificationCategory,
  NotificationChannel,
} from "@academorix/domain";

import type { AcademorixClient } from "../client";
import type Client from "../generated/encore-client";

/*
 * Type-level drift check for `OPS_ROUTES` (routes-ops.ts), like `routes.fit.ts` → `ROUTE_SERVES`:
 * the wire type each endpoint returns must serve the contract result — every contract field
 * present, with the same kind of value (the wire widens ids and literal unions to strings).
 * A backend change that drops or retypes a field fails `pnpm typecheck` here. Regenerate the
 * client first: `pnpm --filter @academorix/backend gen:client`.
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
type RecordKeys = NotificationCategory | NotificationChannel | AnnouncementPersona | DeliveryStatus;
type Serves<W, C> = [W] extends [Widen<C>] ? true : false;
const fits = <T extends true>(v: T) => v;

export const OPS_ROUTE_SERVES = {
  // notifications
  notifications: fits<Serves<Wire<"notifications", "notifications">, Out<"notifications">>>(true),
  notificationCounts:
    fits<Serves<Wire<"notifications", "notificationCounts">, Out<"notificationCounts">>>(true),
  backgroundJobs:
    fits<Serves<Wire<"notifications", "backgroundJobs">, Out<"backgroundJobs">>>(true),
  retryBackgroundJob:
    fits<Serves<Wire<"notifications", "retryBackgroundJob">, Out<"retryBackgroundJob">>>(true),
  discardBackgroundJob:
    fits<Serves<Wire<"notifications", "discardBackgroundJob">, Out<"discardBackgroundJob">>>(true),
  markNotifications:
    fits<Serves<Wire<"notifications", "markNotifications">, Out<"markNotifications">>>(true),
  actOnNotification:
    fits<Serves<Wire<"notifications", "actOnNotification">, Out<"actOnNotification">>>(true),
  notificationPreferences:
    fits<Serves<Wire<"notifications", "notificationPreferences">, Out<"notificationPreferences">>>(
      true,
    ),
  updateNotificationPreferences:
    fits<
      Serves<
        Wire<"notifications", "updateNotificationPreferences">,
        Out<"updateNotificationPreferences">
      >
    >(true),
  registerPushDevice:
    fits<Serves<Wire<"notifications", "registerPushDevice">, Out<"registerPushDevice">>>(true),
  unregisterPushDevice:
    fits<Serves<Wire<"notifications", "unregisterPushDevice">, Out<"unregisterPushDevice">>>(true),
  adminNotificationSettings:
    fits<
      Serves<Wire<"notifications", "adminNotificationSettings">, Out<"adminNotificationSettings">>
    >(true),
  updateNotificationDefaults:
    fits<
      Serves<Wire<"notifications", "updateNotificationDefaults">, Out<"updateNotificationDefaults">>
    >(true),
  testNotificationChannel:
    fits<Serves<Wire<"notifications", "testNotificationChannel">, Out<"testNotificationChannel">>>(
      true,
    ),
  emailBrandingPreview:
    fits<Serves<Wire<"notifications", "emailBrandingPreview">, Out<"emailBrandingPreview">>>(true),
  sendEmailBrandingTest:
    fits<Serves<Wire<"notifications", "sendEmailBrandingTest">, Out<"sendEmailBrandingTest">>>(
      true,
    ),
  notificationTemplateCopy:
    fits<Serves<Wire<"notifications", "templateCopy">, Out<"notificationTemplateCopy">>>(true),
  saveNotificationTemplateCopy:
    fits<Serves<Wire<"notifications", "saveTemplateCopy">, Out<"saveNotificationTemplateCopy">>>(
      true,
    ),
  adminAudienceOptions:
    fits<Serves<Wire<"notifications", "adminAudienceOptions">, Out<"adminAudienceOptions">>>(true),
  previewAudience:
    fits<Serves<Wire<"notifications", "previewAudience">, Out<"previewAudience">>>(true),
  sendAnnouncement:
    fits<Serves<Wire<"notifications", "sendAnnouncement">, Out<"sendAnnouncement">>>(true),
  adminDeliveryLog:
    fits<Serves<Wire<"notifications", "adminDeliveryLog">, Out<"adminDeliveryLog">>>(true),
  retryDelivery: fits<Serves<Wire<"notifications", "retryDelivery">, Out<"retryDelivery">>>(true),
  announcements:
    fits<Serves<Wire<"notifications", "announcements">["items"], Out<"announcements">>>(true),
  markAnnouncementRead:
    fits<Serves<Wire<"notifications", "markAnnouncementRead">, Out<"markAnnouncementRead">>>(true),
  // safety
  familySafety: fits<Serves<Wire<"safety", "familySafety">, Out<"familySafety">>>(true),
  pickupOverview: fits<Serves<Wire<"safety", "pickupOverview">, Out<"pickupOverview">>>(true),
  savePickupPerson: fits<Serves<Wire<"safety", "savePickupPerson">, Out<"savePickupPerson">>>(true),
  revokePickupPerson:
    fits<Serves<Wire<"safety", "revokePickupPerson">, Out<"revokePickupPerson">>>(true),
  issuePickupCode: fits<Serves<Wire<"safety", "issuePickupCode">, Out<"issuePickupCode">>>(true),
  cancelPickupCode: fits<Serves<Wire<"safety", "cancelPickupCode">, Out<"cancelPickupCode">>>(true),
  sessionTracker: fits<Serves<Wire<"safety", "sessionTracker">, Out<"sessionTracker">>>(true),
  consentCenter: fits<Serves<Wire<"safety", "consentCenter">, Out<"consentCenter">>>(true),
  setConsent: fits<Serves<Wire<"safety", "setConsent">, Out<"setConsent">>>(true),
  accessLog: fits<Serves<Wire<"safety", "accessLog">, Out<"accessLog">>>(true),
  familyConsentStatus:
    fits<Serves<Wire<"safety", "familyConsentStatus">, Out<"familyConsentStatus">>>(true),
  giveFamilyConsent:
    fits<Serves<Wire<"safety", "giveFamilyConsent">, Out<"giveFamilyConsent">>>(true),
  withdrawFamilyConsent:
    fits<Serves<Wire<"safety", "withdrawFamilyConsent">, Out<"withdrawFamilyConsent">>>(true),
  familyConsentReport:
    fits<Serves<Wire<"safety", "familyConsentReport">, Out<"familyConsentReport">>>(true),
  incidents: fits<Serves<Wire<"safety", "incidents">["incidents"], Out<"incidents">>>(true),
  incident: fits<Serves<Wire<"safety", "incident">, Out<"incident">>>(true),
  signOffIncident: fits<Serves<Wire<"safety", "signOffIncident">, Out<"signOffIncident">>>(true),
  myEmergencyAlerts:
    fits<Serves<Wire<"safety", "myEmergencyAlerts">["alerts"], Out<"myEmergencyAlerts">>>(true),
  acknowledgeEmergency:
    fits<Serves<Wire<"safety", "acknowledgeEmergency">, Out<"acknowledgeEmergency">>>(true),
  sessionSafety: fits<Serves<Wire<"safety", "sessionSafety">, Out<"sessionSafety">>>(true),
  safetyAthleteName:
    fits<Serves<Wire<"safety", "safetyAthleteName">, Out<"safetyAthleteName">>>(true),
  pickupPersonPhoto:
    fits<Serves<Wire<"safety", "pickupPersonPhoto">, Out<"pickupPersonPhoto">>>(true),
  advanceSession: fits<Serves<Wire<"safety", "advanceSession">, Out<"advanceSession">>>(true),
  verifyPickup: fits<Serves<Wire<"safety", "verifyPickup">, Out<"verifyPickup">>>(true),
  reportIncident: fits<Serves<Wire<"safety", "reportIncident">, Out<"reportIncident">>>(true),
  incidentAttachmentUrl:
    fits<Serves<Wire<"safety", "incidentAttachmentUrl">, Out<"incidentAttachmentUrl">>>(true),
  advanceRtp: fits<Serves<Wire<"safety", "advanceRtp">, Out<"advanceRtp">>>(true),
  emergencyBroadcast:
    fits<Serves<Wire<"safety", "emergencyBroadcast">, Out<"emergencyBroadcast">>>(true),
  safetySettings: fits<Serves<Wire<"safety", "safetySettings">, Out<"safetySettings">>>(true),
  saveRatioRules: fits<Serves<Wire<"safety", "saveRatioRules">, Out<"saveRatioRules">>>(true),
  savePickupPolicy: fits<Serves<Wire<"safety", "savePickupPolicy">, Out<"savePickupPolicy">>>(true),
  saveAutonomyPolicy:
    fits<Serves<Wire<"safety", "saveAutonomyPolicy">, Out<"saveAutonomyPolicy">>>(true),
  adminPickupEvents:
    fits<Serves<Wire<"safety", "adminPickupEvents">, Out<"adminPickupEvents">>>(true),
  consentReport: fits<Serves<Wire<"safety", "consentReport">, Out<"consentReport">>>(true),
  recordPaperConsentForm:
    fits<Serves<Wire<"safety", "recordPaperConsentForm">, Out<"recordPaperConsentForm">>>(true),
  paperFormFileUrl: fits<Serves<Wire<"safety", "paperFormFileUrl">, Out<"paperFormFileUrl">>>(true),
  adminAccessLog:
    fits<Serves<Wire<"safety", "adminAccessLog">["rows"], Out<"adminAccessLog">>>(true),
  adminIncidentReporting:
    fits<Serves<Wire<"safety", "adminIncidentReporting">, Out<"adminIncidentReporting">>>(true),
  adminIncidents:
    fits<Serves<Wire<"safety", "adminIncidents">["incidents"], Out<"adminIncidents">>>(true),
  recordRtpClearance:
    fits<Serves<Wire<"safety", "recordRtpClearance">, Out<"recordRtpClearance">>>(true),
  emergencyCandidates:
    fits<Serves<Wire<"safety", "emergencyCandidates">["candidates"], Out<"emergencyCandidates">>>(
      true,
    ),
  emergencyBroadcasts:
    fits<Serves<Wire<"safety", "emergencyBroadcasts">["broadcasts"], Out<"emergencyBroadcasts">>>(
      true,
    ),
  sendEmergencyBroadcast:
    fits<Serves<Wire<"safety", "sendEmergencyBroadcast">, Out<"sendEmergencyBroadcast">>>(true),
  closeEmergencyBroadcast:
    fits<Serves<Wire<"safety", "closeEmergencyBroadcast">, Out<"closeEmergencyBroadcast">>>(true),
  confirmEmergencyReached:
    fits<Serves<Wire<"safety", "confirmEmergencyReached">, Out<"confirmEmergencyReached">>>(true),
  resendEmergencyBroadcast:
    fits<Serves<Wire<"safety", "resendEmergencyBroadcast">, Out<"resendEmergencyBroadcast">>>(true),
  discardEmergencyBroadcast:
    fits<Serves<Wire<"safety", "discardEmergencyBroadcast">, Out<"discardEmergencyBroadcast">>>(
      true,
    ),
  // medical (status only)
  medicalRoster: fits<Serves<Wire<"medical", "medicalRoster">, Out<"medicalRoster">>>(true),
  teamMedicalStatus:
    fits<Serves<Wire<"medical", "teamMedicalStatus">["athletes"], Out<"teamMedicalStatus">>>(true),
  // documents
  documentQueue: fits<Serves<Wire<"documents", "documentQueue">, Out<"documentQueue">>>(true),
  rejectDocument: fits<Serves<Wire<"documents", "rejectDocument">, Out<"rejectDocument">>>(true),
  openDocument: fits<Serves<Wire<"documents", "openDocument">, Out<"openDocument">>>(true),
  attachDocumentFile:
    fits<Serves<Wire<"documents", "attachDocumentFile">, Out<"attachDocumentFile">>>(true),
  myDocuments: fits<Serves<Wire<"documents", "myDocuments">, Out<"myDocuments">>>(true),
  runExpiryReminders:
    fits<Serves<Wire<"documents", "runExpiryReminders">, Out<"runExpiryReminders">>>(true),
  documentTemplates:
    fits<Serves<Wire<"documents", "documentTemplates">["templates"], Out<"documentTemplates">>>(
      true,
    ),
  documentTemplateVersions:
    fits<
      Serves<
        Wire<"documents", "documentTemplateVersions">["versions"],
        Out<"documentTemplateVersions">
      >
    >(true),
  saveDocumentTemplate:
    fits<Serves<Wire<"documents", "saveDocumentTemplate">, Out<"saveDocumentTemplate">>>(true),
  sendForSignature:
    fits<Serves<Wire<"documents", "sendForSignature">, Out<"sendForSignature">>>(true),
  signatureRequests:
    fits<Serves<Wire<"documents", "signatureRequests">["requests"], Out<"signatureRequests">>>(
      true,
    ),
  signatureRequest:
    fits<Serves<Wire<"documents", "signatureRequest">, Out<"signatureRequest">>>(true),
  signDocument: fits<Serves<Wire<"documents", "signDocument">, Out<"signDocument">>>(true),
  declineSignature:
    fits<Serves<Wire<"documents", "declineSignature">, Out<"declineSignature">>>(true),
  cancelSignatureRequest:
    fits<Serves<Wire<"documents", "cancelSignatureRequest">, Out<"cancelSignatureRequest">>>(true),
};
