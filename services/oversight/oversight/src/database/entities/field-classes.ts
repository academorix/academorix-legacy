import { defineFieldClasses } from "@academorix/audit";

/*
 * The data class of every field of oversight's entities (read by `packages/academorix/cli/src/core/scripts/gen/field-classes.script.mjs` into
 * `apps/academorix/docs/src/internal/privacy/field-classes.json`; nothing reads it at run time). Nothing here is personal: register
 * references, office / area ids, sport keys, licence words, dates and counts of academies; the one
 * secret is an inspector's sealed device key.
 */
export const FIELD_CLASSES = defineFieldClasses({
  RegisterAcademyRow: {
    authorityId: "internal",
    academyRef: "internal",
    officeIds: "internal",
    areaPaths: "internal",
    sports: "internal",
    licenceStatus: "internal",
    licenceExpiresOn: "internal",
    reportsThrough: "internal",
    lastReportedOn: "internal",
    updatedAt: "internal",
  },
  FigureCellRow: {
    authorityId: "internal",
    cell: "internal",
    officeIds: "internal",
    areaPaths: "internal",
    sports: "internal",
    academies: "internal",
    licensed: "internal",
    lapsed: "internal",
    pausedOrSuspended: "internal",
    revoked: "internal",
    applicants: "internal",
    expiringIn30Days: "internal",
    reportingThroughAcademorix: "internal",
    lateLastNight: "internal",
    workedOutAt: "internal",
  },
  FigureRunRow: {
    authorityId: "internal",
    workedOutAt: "internal",
    registerRows: "internal",
    cells: "internal",
  },
  // The audit log holds an official's user id (an identifier, no name) and codes: internal.
  AuthorityAuditLineRow: {
    authorityId: "internal",
    seq: "internal",
    at: "internal",
    actorKind: "internal",
    actorUserId: "internal",
    actorRole: "internal",
    kind: "internal",
    whatKey: "internal",
    whatParams: "internal",
    detailKey: "internal",
    detailParams: "internal",
    academyKind: "internal",
    academyRef: "internal",
    reference: "internal",
    prevHash: "internal",
    hash: "internal",
  },
  // Video and voice answers (ACA-878): switches, a retention and the head of licensing's user id.
  AnswerMediaSettingsRow: {
    authorityId: "internal",
    videoAnswers: "internal",
    voiceAnswers: "internal",
    retentionMonths: "internal",
    updatedBy: "internal",
    updatedAt: "internal",
  },
  // A recording permit: the inspector's user id (no name), references, the notice's version and times.
  // The clip itself is a private `visit_video` / `visit_voice_note` file, never a column here.
  AnswerRecordingRow: {
    authorityId: "internal",
    recordingId: "internal",
    purpose: "internal",
    academyRef: "internal",
    visitRef: "internal",
    itemKey: "internal",
    recordedBy: "internal",
    recorderRole: "internal",
    noticeVersion: "internal",
    noticeShownAt: "internal",
    toldPresent: "internal",
    permittedAt: "internal",
    permitExpiresAt: "internal",
    maxDurationMs: "internal",
    maxBytes: "internal",
    retainUntil: "internal",
  },
  // An inspector's device key (ACA-860): the official's user id (no name), the key id and times are
  // internal; the sealed key is a key: never shown, never returned except to its own official.
  InspectorDeviceKeyRow: {
    authorityId: "internal",
    officialId: "internal",
    slot: "internal",
    keyId: "internal",
    sealKeyId: "internal",
    keyBlob: "secret",
    issuedAt: "internal",
    rotateAt: "internal",
    retiredAt: "internal",
  },
});
