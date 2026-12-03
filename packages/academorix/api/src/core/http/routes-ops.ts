import { encodeDocumentOpenNote } from "@academorix/domain";

import { ApiError } from "../errors";
import {
  isFileRef,
  UPLOADS_UNAVAILABLE_CODE,
  UploadsUnavailableError,
  type FileInput,
} from "../platform/files";
import type Client from "../generated/encore-client";
import type { HttpRoutes } from "./routes";

/*
 * The operations lane's slice of the method map (BE-2): notifications, safety, medical status,
 * documents + files. Spread into `HTTP_ROUTES` (routes.ts) — kept in its own file so parallel
 * lanes don't edit the same table. Same rules as routes.ts: one entry per contract method, the
 * wire cast is made honest by `routes-ops.fit.ts` (typecheck) and the contract scenarios.
 *
 * Safeguarding case management, staff credentials and the medical card / profile / clinical
 * writes are mapped in `routes-care.ts`.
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

export const OPS_ROUTES: HttpRoutes = {
  // --- notifications (services/platform/notifications) ---------------------------------------------------
  notifications: {
    service: "notifications",
    endpoint: "GET /notifications",
    impl: (c) => (q) => wire(c.enc.notifications.notifications({ ...q })),
  },
  notificationCounts: {
    service: "notifications",
    endpoint: "GET /notifications/counts",
    impl: (c) => () => wire(c.enc.notifications.notificationCounts()),
  },
  backgroundJobs: {
    service: "notifications",
    endpoint: "GET /notifications/jobs",
    impl: (c) => () => wire(c.enc.notifications.backgroundJobs()),
  },
  retryBackgroundJob: {
    service: "notifications",
    endpoint: "POST /notifications/jobs/:id/retry",
    impl: (c) => (i) =>
      wire(c.enc.notifications.retryBackgroundJob(i.id, { idempotencyKey: i.idempotencyKey })),
  },
  discardBackgroundJob: {
    service: "notifications",
    endpoint: "POST /notifications/jobs/:id/discard",
    impl: (c) => (i) =>
      wire(c.enc.notifications.discardBackgroundJob(i.id, { idempotencyKey: i.idempotencyKey })),
  },
  markNotifications: {
    service: "notifications",
    endpoint: "POST /notifications/mark",
    impl: (c) => (i) =>
      wire(
        c.enc.notifications.markNotifications({
          idempotencyKey: i.idempotencyKey,
          ids: i.ids === "all" ? "all" : [...i.ids],
          action: i.action,
        }),
      ),
  },
  actOnNotification: {
    service: "notifications",
    endpoint: "POST /notifications/:id/act",
    impl: (c) => (i) =>
      wire(
        c.enc.notifications.actOnNotification(i.notificationId, {
          idempotencyKey: i.idempotencyKey,
          action: i.action,
        }),
      ),
  },
  notificationPreferences: {
    service: "notifications",
    endpoint: "GET /notifications/preferences",
    impl: (c) => () => wire(c.enc.notifications.notificationPreferences()),
  },
  updateNotificationPreferences: {
    service: "notifications",
    endpoint: "PATCH /notifications/preferences",
    impl: (c) => (i) =>
      wire(
        c.enc.notifications.updateNotificationPreferences({
          idempotencyKey: i.idempotencyKey,
          patch: w(i.patch) as never,
        }),
      ),
  },
  registerPushDevice: {
    service: "notifications",
    endpoint: "POST /notifications/push-devices",
    impl: (c) => (i) => wire(c.enc.notifications.registerPushDevice(w(i))),
  },
  unregisterPushDevice: {
    service: "notifications",
    // ACA-2952 G5: the push token in the body, never the path.
    endpoint: "POST /notifications/push-devices/revoke",
    impl: (c) => (i) => wire(c.enc.notifications.unregisterPushDevice({ token: i.token })),
  },
  adminNotificationSettings: {
    service: "notifications",
    endpoint: "GET /notifications/admin/settings",
    impl: (c) => () => wire(c.enc.notifications.adminNotificationSettings()),
  },
  updateNotificationDefaults: {
    service: "notifications",
    endpoint: "PATCH /notifications/admin/settings",
    impl: (c) => (i) =>
      wire(
        c.enc.notifications.updateNotificationDefaults({
          idempotencyKey: i.idempotencyKey,
          ...(i.matrix ? { matrix: w(i.matrix) as never } : {}),
          ...(i.modes ? { mode: w(i.modes) as never } : {}),
          ...(i.quietHours ? { quietHours: i.quietHours } : {}),
          ...(i.digestAt ? { digestAt: i.digestAt } : {}),
          ...(i.fallback ? { fallback: [...i.fallback] } : {}),
        }),
      ),
  },
  testNotificationChannel: {
    service: "notifications",
    endpoint: "POST /notifications/admin/test-send",
    impl: (c) => (i) =>
      wire(
        c.enc.notifications.testNotificationChannel({
          idempotencyKey: i.idempotencyKey,
          channel: i.channel,
        }),
      ),
  },
  emailBrandingPreview: {
    service: "notifications",
    endpoint: "GET /notifications/admin/email-branding/preview",
    impl: (c) => (i) =>
      wire(
        c.enc.notifications.emailBrandingPreview({
          template: i.template,
          ...(i.locale ? { locale: i.locale } : {}),
        }),
      ),
  },
  sendEmailBrandingTest: {
    service: "notifications",
    endpoint: "POST /notifications/admin/email-branding/test-send",
    impl: (c) => (i) =>
      wire(
        c.enc.notifications.sendEmailBrandingTest({
          idempotencyKey: i.idempotencyKey,
          template: i.template,
          ...(i.locale ? { locale: i.locale } : {}),
        }),
      ),
  },
  notificationTemplateCopy: {
    service: "notifications",
    endpoint: "GET /notifications/admin/templates/:key/:locale",
    impl: (c) => (i) => wire(c.enc.notifications.templateCopy(i.key, i.locale)),
  },
  saveNotificationTemplateCopy: {
    service: "notifications",
    endpoint: "PUT /notifications/admin/templates/:key/:locale",
    impl: (c) => (i) =>
      wire(
        c.enc.notifications.saveTemplateCopy(i.key, i.locale, {
          idempotencyKey: i.idempotencyKey,
          channel: i.channel,
          status: i.status,
          subject: i.subject,
          body: i.body,
        }),
      ),
  },
  adminAudienceOptions: {
    service: "notifications",
    endpoint: "GET /notifications/admin/audience/options",
    impl: (c) => () => wire(c.enc.notifications.adminAudienceOptions()),
  },
  previewAudience: {
    service: "notifications",
    endpoint: "POST /notifications/admin/audience/preview",
    impl: (c) => (a) => wire(c.enc.notifications.previewAudience(w(a))),
  },
  sendAnnouncement: {
    service: "notifications",
    endpoint: "POST /notifications/admin/announcements",
    impl: (c) => (i) =>
      wire(
        c.enc.notifications.sendAnnouncement({
          idempotencyKey: i.idempotencyKey,
          audience: w(i.audience),
          channels: [...i.channels],
          title: i.title,
          body: i.body,
          ...(i.translations ? { translations: w(i.translations) as never } : {}),
          pinned: i.pinned,
          sendAt: i.sendAt,
        }),
      ),
  },
  adminDeliveryLog: {
    service: "notifications",
    endpoint: "GET /notifications/admin/deliveries",
    impl: (c) => (q) => wire(c.enc.notifications.adminDeliveryLog({ ...q })),
  },
  retryDelivery: {
    service: "notifications",
    endpoint: "POST /notifications/admin/deliveries/:id/retry",
    impl: (c) => (i) =>
      wire(c.enc.notifications.retryDelivery(i.deliveryId, { idempotencyKey: i.idempotencyKey })),
  },
  announcements: {
    service: "notifications",
    endpoint: "GET /notifications/announcements",
    impl: (c) => async () => wire((await c.enc.notifications.announcements()).items),
  },
  markAnnouncementRead: {
    service: "notifications",
    endpoint: "POST /notifications/announcements/:announcementId/read",
    impl: (c) => (id) => wire(c.enc.notifications.markAnnouncementRead(id)),
  },

  // --- safety core (services/care/safety): pickup, incidents, ratios, policies, consents, emergency ---
  familySafety: {
    service: "safety",
    endpoint: "GET /safety/family",
    impl: (c) => () => wire(c.enc.safety.familySafety()),
  },
  pickupOverview: {
    service: "safety",
    endpoint: "GET /safety/pickup-overview/:athleteId",
    impl: (c) => (id) => wire(c.enc.safety.pickupOverview(id)),
  },
  savePickupPerson: {
    service: "safety",
    endpoint: "POST /safety/pickup-people",
    impl: (c) => (i) => wire(c.enc.safety.savePickupPerson(w(i) as never)),
  },
  revokePickupPerson: {
    service: "safety",
    endpoint: "PUT /safety/pickup-people/:id/revoke",
    impl: (c) => (i) =>
      wire(c.enc.safety.revokePickupPerson(i.id, { idempotencyKey: i.idempotencyKey })),
  },
  issuePickupCode: {
    service: "safety",
    endpoint: "POST /safety/pickup-codes",
    impl: (c) => (i) => wire(c.enc.safety.issuePickupCode(w(i))),
  },
  cancelPickupCode: {
    service: "safety",
    endpoint: "PUT /safety/pickup-codes/cancel",
    impl: (c) => (i) =>
      wire(c.enc.safety.cancelPickupCode({ idempotencyKey: i.idempotencyKey, code: i.code })),
  },
  sessionTracker: {
    service: "safety",
    endpoint: "GET /safety/tracker/:athleteId",
    impl: (c) => (id) => wire(c.enc.safety.sessionTracker(id)),
  },
  consentCenter: {
    service: "safety",
    endpoint: "GET /safety/consents/:athleteId",
    impl: (c) => (id) => wire(c.enc.safety.consentCenter(id)),
  },
  setConsent: {
    service: "safety",
    endpoint: "PUT /safety/consents/:athleteId",
    impl: (c) => (i) =>
      wire(
        c.enc.safety.setConsent(i.athleteId, {
          idempotencyKey: i.idempotencyKey,
          kind: i.kind,
          granted: i.granted,
          note: i.note ?? null,
          shownTextVersion: i.shownTextVersion ?? null,
        }),
      ),
  },
  accessLog: {
    service: "safety",
    endpoint: "GET /safety/access-log/:athleteId",
    impl: (c) => (id) => wire(c.enc.safety.accessLog(id)),
  },
  // First-use family consent (owner decision of 27 Nov 2026).
  familyConsentStatus: {
    service: "safety",
    endpoint: "GET /safety/family-consent",
    impl: (c) => () => wire(c.enc.safety.familyConsentStatus()),
  },
  giveFamilyConsent: {
    service: "safety",
    endpoint: "POST /safety/family-consent",
    impl: (c) => (i) =>
      wire(
        c.enc.safety.giveFamilyConsent({
          idempotencyKey: i.idempotencyKey,
          version: i.version,
          channel: i.channel,
        }),
      ),
  },
  withdrawFamilyConsent: {
    service: "safety",
    endpoint: "POST /safety/family-consent/withdraw",
    impl: (c) => (i) =>
      wire(
        c.enc.safety.withdrawFamilyConsent({
          idempotencyKey: i.idempotencyKey,
          channel: i.channel,
        }),
      ),
  },
  familyConsentReport: {
    service: "safety",
    endpoint: "GET /safety/admin/family-consents",
    impl: (c) => () => wire(c.enc.safety.familyConsentReport()),
  },
  incidents: {
    service: "safety",
    endpoint: "GET /safety/incidents",
    impl: (c) => async (q) =>
      wire(
        (await c.enc.safety.incidents(q?.athleteId ? { athleteId: q.athleteId } : {})).incidents,
      ),
  },
  incident: {
    service: "safety",
    endpoint: "GET /safety/incidents/:id",
    impl: (c) => (id) => wire(c.enc.safety.incident(id)),
  },
  signOffIncident: {
    service: "safety",
    endpoint: "PUT /safety/incidents/:incidentId/sign-off",
    impl: (c) => (i) =>
      wire(
        c.enc.safety.signOffIncident(i.incidentId, {
          idempotencyKey: i.idempotencyKey,
          agreed: i.agreed,
          comment: i.comment,
        }),
      ),
  },
  myEmergencyAlerts: {
    service: "safety",
    endpoint: "GET /safety/alerts/mine",
    impl: (c) => async () => wire((await c.enc.safety.myEmergencyAlerts()).alerts),
  },
  acknowledgeEmergency: {
    service: "safety",
    endpoint: "PUT /safety/alerts/:broadcastId/ack",
    impl: (c) => (i) =>
      wire(
        c.enc.safety.acknowledgeEmergency(i.broadcastId, {
          idempotencyKey: i.idempotencyKey,
          status: i.status,
          note: i.note ?? null,
        }),
      ),
  },
  sessionSafety: {
    service: "safety",
    endpoint: "GET /safety/sessions/:eventId",
    impl: (c) => (id) => wire(c.enc.safety.sessionSafety(id)),
  },
  safetyAthleteName: {
    service: "safety",
    endpoint: "GET /safety/athletes/:athleteId/name",
    impl: (c) => (id) => wire(c.enc.safety.safetyAthleteName(id)),
  },
  pickupPersonPhoto: {
    service: "safety",
    endpoint: "GET /safety/sessions/:eventId/pickup-photo/:authorisationId",
    impl: (c) => (i) => wire(c.enc.safety.pickupPersonPhoto(i.eventId, i.authorisationId)),
  },
  advanceSession: {
    service: "safety",
    endpoint: "POST /safety/sessions/:eventId/stage",
    impl: (c) => (i) =>
      wire(
        c.enc.safety.advanceSession(i.eventId, {
          idempotencyKey: i.idempotencyKey,
          athleteIds: [...i.athleteIds],
          stage: i.stage,
        }),
      ),
  },
  verifyPickup: {
    service: "safety",
    endpoint: "POST /safety/pickup-verify",
    impl: (c) => (i) => wire(c.enc.safety.verifyPickup(w(i) as never)),
  },
  reportIncident: {
    service: "safety",
    endpoint: "POST /safety/incidents",
    impl: (c) => (i) => wire(c.enc.safety.reportIncident(w(i) as never)),
  },
  incidentAttachmentUrl: {
    service: "safety",
    endpoint: "GET /safety/incidents/:incidentId/attachments/:fileId",
    impl: (c) => (i) => wire(c.enc.safety.incidentAttachmentUrl(i.incidentId, i.fileId)),
  },
  advanceRtp: {
    service: "safety",
    endpoint: "PUT /safety/incidents/:incidentId/rtp",
    impl: (c) => (i) =>
      wire(
        c.enc.safety.advanceRtp(i.incidentId, {
          idempotencyKey: i.idempotencyKey,
          ...(i.fromStage ? { fromStage: i.fromStage } : {}),
        }),
      ),
  },
  emergencyBroadcast: {
    service: "safety",
    endpoint: "GET /safety/emergency-broadcasts/:id",
    impl: (c) => (id) => wire(c.enc.safety.emergencyBroadcast(id)),
  },
  safetySettings: {
    service: "safety",
    endpoint: "GET /safety/settings",
    impl: (c) => () => wire(c.enc.safety.safetySettings()),
  },
  saveRatioRules: {
    service: "safety",
    endpoint: "PUT /safety/settings/ratio",
    impl: (c) => (i) =>
      wire(c.enc.safety.saveRatioRules({ idempotencyKey: i.idempotencyKey, rules: w(i.rules) })),
  },
  savePickupPolicy: {
    service: "safety",
    endpoint: "PUT /safety/settings/pickup",
    impl: (c) => (i) =>
      wire(
        c.enc.safety.savePickupPolicy({
          idempotencyKey: i.idempotencyKey,
          policy: w(i.policy) as never,
        }),
      ),
  },
  saveAutonomyPolicy: {
    service: "safety",
    endpoint: "PUT /safety/settings/autonomy",
    impl: (c) => (i) =>
      wire(
        c.enc.safety.saveAutonomyPolicy({
          idempotencyKey: i.idempotencyKey,
          policy: w(i.policy) as never,
        }),
      ),
  },
  adminPickupEvents: {
    service: "safety",
    endpoint: "GET /safety/admin/pickups",
    impl: (c) => (q) => wire(c.enc.safety.adminPickupEvents(q ?? {})),
  },
  consentReport: {
    service: "safety",
    endpoint: "GET /safety/admin/consents",
    impl: (c) => () => wire(c.enc.safety.consentReport()),
  },
  // ACA-2584: a guardian's signed paper form on file (never the guardian's own consent).
  recordPaperConsentForm: {
    service: "safety",
    endpoint: "POST /safety/admin/consents/:athleteId/paper-forms",
    impl: (c) => (i) =>
      wire(
        c.enc.safety.recordPaperConsentForm(i.athleteId, {
          idempotencyKey: i.idempotencyKey,
          kind: i.kind,
          fileId: i.fileId,
          formTemplateId: i.formTemplateId,
          formVersion: i.formVersion,
          attest: i.attest,
          attestationVersion: i.attestationVersion,
        }),
      ),
  },
  paperFormFileUrl: {
    service: "safety",
    endpoint: "GET /safety/consents/:athleteId/paper-forms/:paperFormId/file",
    impl: (c) => (i) => wire(c.enc.safety.paperFormFileUrl(i.athleteId, i.paperFormId)),
  },
  adminAccessLog: {
    service: "safety",
    endpoint: "GET /safety/admin/access-log",
    impl: (c) => async (q) => wire((await c.enc.safety.adminAccessLog({ ...q })).rows),
  },
  adminIncidentReporting: {
    service: "safety",
    endpoint: "GET /safety/admin/incidents/reporting",
    impl: (c) => () => wire(c.enc.safety.adminIncidentReporting()),
  },
  adminIncidents: {
    service: "safety",
    endpoint: "GET /safety/admin/incidents",
    impl: (c) => async () => wire((await c.enc.safety.adminIncidents()).incidents),
  },
  recordRtpClearance: {
    service: "safety",
    endpoint: "PUT /safety/incidents/:incidentId/clearance",
    impl: (c) => (i) =>
      wire(
        c.enc.safety.recordRtpClearance(i.incidentId, {
          idempotencyKey: i.idempotencyKey,
          clinician: i.clinician,
          reference: i.reference,
        }),
      ),
  },
  emergencyCandidates: {
    service: "safety",
    endpoint: "GET /safety/emergency-candidates",
    impl: (c) => async () => wire((await c.enc.safety.emergencyCandidates()).candidates),
  },
  emergencyBroadcasts: {
    service: "safety",
    endpoint: "GET /safety/emergency-broadcasts",
    impl: (c) => async () => wire((await c.enc.safety.emergencyBroadcasts()).broadcasts),
  },
  sendEmergencyBroadcast: {
    service: "safety",
    endpoint: "POST /safety/emergency-broadcasts",
    impl: (c) => (i) =>
      wire(
        c.enc.safety.sendEmergencyBroadcast({
          idempotencyKey: i.idempotencyKey,
          kind: i.kind,
          title: i.title,
          message: i.message,
          eventIds: [...i.eventIds],
          cancelSessions: i.cancelSessions,
        }),
      ),
  },
  closeEmergencyBroadcast: {
    service: "safety",
    endpoint: "PUT /safety/emergency-broadcasts/:id/close",
    impl: (c) => (i) =>
      wire(c.enc.safety.closeEmergencyBroadcast(i.id, { idempotencyKey: i.idempotencyKey })),
  },
  confirmEmergencyReached: {
    service: "safety",
    endpoint: "PUT /safety/emergency-broadcasts/:id/reached",
    impl: (c) => (i) =>
      wire(
        c.enc.safety.confirmEmergencyReached(i.id, {
          idempotencyKey: i.idempotencyKey,
          userIds: [...i.userIds],
        }),
      ),
  },
  resendEmergencyBroadcast: {
    service: "safety",
    endpoint: "PUT /safety/emergency-broadcasts/:id/resend",
    impl: (c) => (i) =>
      wire(c.enc.safety.resendEmergencyBroadcast(i.id, { idempotencyKey: i.idempotencyKey })),
  },
  discardEmergencyBroadcast: {
    service: "safety",
    endpoint: "PUT /safety/emergency-broadcasts/:id/discard",
    impl: (c) => (i) =>
      wire(c.enc.safety.discardEmergencyBroadcast(i.id, { idempotencyKey: i.idempotencyKey })),
  },

  // --- medical (services/care/medical, its own database): status counts + clearance status only ------
  medicalRoster: {
    service: "medical",
    endpoint: "GET /medical/roster",
    impl: (c) => (q) => wire(c.enc.medical.medicalRoster({ ...q })),
  },
  teamMedicalStatus: {
    service: "medical",
    endpoint: "GET /medical/teams/:teamId/status",
    impl: (c) => async (teamId) => wire((await c.enc.medical.teamMedicalStatus(teamId)).athletes),
  },

  // --- documents (services/care/documents) + files (services/platform/files, private bucket) ------------------
  documentQueue: {
    service: "documents",
    endpoint: "GET /documents/queue",
    impl: (c) => (q) => wire(c.enc.documents.documentQueue({ ...q })),
  },
  // Made in people, mirrored by documents, and the family is told (replaces people's route).
  rejectDocument: {
    service: "documents",
    endpoint: "PUT /documents/:documentId/reject",
    impl: (c) => (i) =>
      wire(
        c.enc.documents.rejectDocument(i.documentId, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
        }),
      ),
  },
  // ACA-3225: the reason first; the family's access log and the audit chain, then the link.
  // The reason is a closed-list word in the query; the "Other" note goes in the
  // X-Document-Open-Note header, percent-encoded, never in the URL (URLs reach logs).
  openDocument: {
    service: "documents",
    endpoint: "GET /documents/:documentId/open",
    impl: (c) => (documentId, q) =>
      wire(
        c.enc.documents.openDocument(documentId, {
          reason: q.reason,
          ...(q.note ? { note: encodeDocumentOpenNote(q.note) } : {}),
        }),
      ),
  },
  attachDocumentFile: {
    service: "documents",
    endpoint:
      "POST /files/uploads → PUT signed URL → PUT /files/:id/complete → PUT /documents/:documentId/file",
    impl: (c) => async (i) => {
      const fileId = await uploadFile(c.enc, i.idempotencyKey, "document", i.file);
      return wire(
        c.enc.documents.attachDocumentFile(i.documentId, {
          idempotencyKey: i.idempotencyKey,
          fileId,
        }),
      );
    },
  },
  myDocuments: {
    service: "documents",
    endpoint: "GET /documents/mine",
    impl: (c) => () => wire(c.enc.documents.myDocuments()),
  },
  runExpiryReminders: {
    service: "documents",
    endpoint: "POST /documents/reminders/run",
    impl: (c) => (i) =>
      wire(c.enc.documents.runExpiryReminders({ idempotencyKey: i.idempotencyKey })),
  },
  documentTemplates: {
    service: "documents",
    endpoint: "GET /documents/templates",
    impl: (c) => async (q) => wire((await c.enc.documents.documentTemplates({ ...q })).templates),
  },
  documentTemplateVersions: {
    service: "documents",
    endpoint: "GET /documents/templates/:id/versions",
    impl: (c) => async (id) => wire((await c.enc.documents.documentTemplateVersions(id)).versions),
  },
  saveDocumentTemplate: {
    service: "documents",
    endpoint: "POST /documents/templates",
    impl: (c) => (i) =>
      wire(
        c.enc.documents.saveDocumentTemplate({
          idempotencyKey: i.idempotencyKey,
          ...(i.templateId ? { templateId: i.templateId } : {}),
          kind: i.kind,
          title: i.title,
          body: i.body,
          validForMonths: i.validForMonths,
          requiredForRegistration: i.requiredForRegistration,
          ...(i.status ? { status: i.status } : {}),
        }),
      ),
  },
  sendForSignature: {
    service: "documents",
    endpoint: "POST /documents/signature-requests",
    impl: (c) => (i) =>
      wire(
        c.enc.documents.sendForSignature({
          idempotencyKey: i.idempotencyKey,
          templateId: i.templateId,
          athleteIds: [...i.athleteIds],
          dueOn: i.dueOn ?? null,
        }),
      ),
  },
  signatureRequests: {
    service: "documents",
    endpoint: "GET /documents/signature-requests",
    impl: (c) => async (q) => wire((await c.enc.documents.signatureRequests({ ...q })).requests),
  },
  signatureRequest: {
    service: "documents",
    endpoint: "GET /documents/signature-requests/:id",
    impl: (c) => (id) => wire(c.enc.documents.signatureRequest(id)),
  },
  signDocument: {
    service: "documents",
    endpoint: "PUT /documents/signature-requests/:requestId/sign",
    impl: (c) => (i) =>
      wire(
        c.enc.documents.signDocument(i.requestId, {
          idempotencyKey: i.idempotencyKey,
          typedName: i.typedName,
          drawnSvgPath: i.drawnSvgPath,
          agreed: i.agreed,
          deviceHint: i.deviceHint ?? null,
        }),
      ),
  },
  declineSignature: {
    service: "documents",
    endpoint: "PUT /documents/signature-requests/:requestId/decline",
    impl: (c) => (i) =>
      wire(
        c.enc.documents.declineSignature(i.requestId, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
        }),
      ),
  },
  cancelSignatureRequest: {
    service: "documents",
    endpoint: "PUT /documents/signature-requests/:requestId/cancel",
    impl: (c) => (i) =>
      wire(
        c.enc.documents.cancelSignatureRequest(i.requestId, { idempotencyKey: i.idempotencyKey }),
      ),
  },
};

/**
 * The signed-URL upload (files service): ask for a slot (type + size checked first), PUT the
 * bytes straight to the private bucket, then confirm — the file is `scanning` until the scan
 * hook clears it. The draft's `url` is the picked file (`blob:` on the web, `file:` on a
 * device); both read back through `fetch`. The idempotency key is the caller's, suffixed per step.
 */
export async function uploadFile(
  enc: Client,
  key: string,
  purpose:
    | "document"
    | "signature"
    | "pickup_photo"
    | "template"
    | "message"
    | "card_photo"
    | "community_media",
  file: FileInput,
): Promise<string> {
  // Already uploaded through `useFileUpload` (the console dropzone): only its id travels.
  if (isFileRef(file)) return file.id;
  if (!file.url) throw new ApiError("invalid_argument", "Choose a file to upload");
  const slot = await enc.files.requestUpload({
    idempotencyKey: `${key}.upload`,
    purpose,
    name: file.name,
    mime: file.mime,
    sizeBytes: file.sizeBytes,
    sha256: file.sha256 ?? null,
    // A voice note carries its length (message attachments only).
    ...(file.durationSeconds != null ? { durationSeconds: file.durationSeconds } : {}),
  });
  // M11: the caller's identical recent upload was reused; nothing to send or confirm.
  if (slot.reused || slot.uploadUrl === null) return slot.file.id;
  const bytes = await (await fetch(file.url)).blob();
  const put = await fetch(slot.uploadUrl, {
    method: "PUT",
    headers: { "content-type": file.mime },
    body: bytes,
  });
  if (!put.ok) {
    // A link issued before the scanner went away answers the coded refusal (ACA-2192): it maps
    // to `UploadsUnavailableError`, so the screen shows its own sentence, not a retry (ACA-2224).
    const refused = await uploadRefusal(put);
    if (refused) throw refused;
    throw new ApiError("unavailable", "The upload didn't go through — try again");
  }
  await enc.files.completeUpload(slot.file.id, { idempotencyKey: `${key}.complete` });
  return slot.file.id;
}

/** The coded "uploads aren't available" refusal in a failed PUT's JSON body, else null. */
async function uploadRefusal(put: Response): Promise<UploadsUnavailableError | null> {
  try {
    const body = (await put.json()) as { code?: unknown; message?: unknown };
    if (body.code !== UPLOADS_UNAVAILABLE_CODE) return null;
    return typeof body.message === "string" && body.message.trim()
      ? new UploadsUnavailableError(body.message)
      : new UploadsUnavailableError();
  } catch {
    return null;
  }
}
