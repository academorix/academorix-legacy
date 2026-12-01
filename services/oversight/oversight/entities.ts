import { defineEntity, p } from "@mikro-orm/core";

/*
 * oversight's tables (migrations 1 to 4). Every one is authority-owned under RLS on `authority_id`
 * (`app.authority_id`, see authority-context.ts); the store writes through `em.execute` inside
 * `withAuthority`. Register references, office / area ids, sport keys, licence words, dates and
 * counts of academies only: no person and no name.
 */

const ts = () => p.datetime().columnType("timestamptz");
const textArray = () => p.array().columnType("text[]");

/** One academy on an authority's licence register. */
export const RegisterAcademyRow = defineEntity({
  name: "RegisterAcademyRow",
  tableName: "academy_register",
  properties: {
    authorityId: p.text().primary(),
    academyRef: p.text().primary(),
    officeIds: textArray(),
    areaPaths: textArray(),
    sports: textArray(),
    licenceStatus: p.text(),
    licenceExpiresOn: p.date().nullable(),
    reportsThrough: p.text(),
    lastReportedOn: p.date().nullable(),
    updatedAt: ts(),
  },
});

/** One precomputed cell of an authority's figures: the counts of academies with one reach signature. */
export const FigureCellRow = defineEntity({
  name: "FigureCellRow",
  tableName: "authority_figure_cells",
  properties: {
    authorityId: p.text().primary(),
    cell: p.text().primary(),
    officeIds: textArray(),
    areaPaths: textArray(),
    sports: textArray(),
    academies: p.integer(),
    licensed: p.integer(),
    lapsed: p.integer(),
    pausedOrSuspended: p.integer(),
    revoked: p.integer(),
    applicants: p.integer(),
    expiringIn30Days: p.integer().fieldName("expiring_in_30_days"),
    reportingThroughAcademorix: p.integer(),
    lateLastNight: p.integer(),
    workedOutAt: ts(),
  },
});

/** When an authority's figures were last worked out. */
export const FigureRunRow = defineEntity({
  name: "FigureRunRow",
  tableName: "authority_figure_runs",
  properties: {
    authorityId: p.text().primary(),
    workedOutAt: ts(),
    registerRows: p.integer(),
    cells: p.integer(),
  },
});

/**
 * One line of an authority's audit log (migration 2, ADR 0065): append-only, hash-chained per
 * authority. Ids, words and codes only; written by audit-store.ts through `em.execute`.
 */
export const AuthorityAuditLineRow = defineEntity({
  name: "AuthorityAuditLineRow",
  tableName: "authority_audit_lines",
  properties: {
    authorityId: p.text().primary(),
    seq: p.bigint("number").primary(),
    at: ts(),
    actorKind: p.text(),
    actorUserId: p.text().nullable(),
    actorRole: p.text().nullable(),
    kind: p.text(),
    whatKey: p.text(),
    whatParams: p.json(),
    detailKey: p.text().nullable(),
    detailParams: p.json(),
    academyKind: p.text().nullable(),
    academyRef: p.text().nullable(),
    reference: p.text().nullable(),
    prevHash: p.text(),
    hash: p.text(),
  },
});

/**
 * An authority's video and voice answer setting (migration 3, ACA-878): no row means the defaults,
 * both off and kept 12 months. `updatedBy` is the head of licensing's user id.
 */
export const AnswerMediaSettingsRow = defineEntity({
  name: "AnswerMediaSettingsRow",
  tableName: "authority_answer_media_settings",
  properties: {
    authorityId: p.text().primary(),
    videoAnswers: p.boolean(),
    voiceAnswers: p.boolean(),
    retentionMonths: p.integer(),
    updatedBy: p.text(),
    updatedAt: ts(),
  },
});

/**
 * One recording permit of a visit answer (migration 3, ACA-878): issued only after the notice, the
 * record that it came first. Ids, references and times only; deleted at `retainUntil`.
 */
export const AnswerRecordingRow = defineEntity({
  name: "AnswerRecordingRow",
  tableName: "visit_answer_recordings",
  properties: {
    authorityId: p.text().primary(),
    recordingId: p.uuid().primary(),
    purpose: p.text(),
    academyRef: p.text(),
    visitRef: p.text(),
    itemKey: p.text(),
    recordedBy: p.text(),
    recorderRole: p.text(),
    noticeVersion: p.text(),
    noticeShownAt: ts(),
    toldPresent: p.boolean(),
    permittedAt: ts(),
    permitExpiresAt: ts(),
    maxDurationMs: p.integer(),
    maxBytes: p.integer(),
    retainUntil: ts(),
  },
});

/**
 * An inspector's device key (migration 4, ACA-860): two slots per official, `current` and `previous`.
 * The key itself is only ever stored sealed (`sealKeyId` names the keyring entry, `keyBlob` the
 * AES-256-GCM envelope); written by device-key-store.ts through `em.execute`.
 */
export const InspectorDeviceKeyRow = defineEntity({
  name: "InspectorDeviceKeyRow",
  tableName: "inspector_device_keys",
  properties: {
    authorityId: p.text().primary(),
    officialId: p.text().primary(),
    slot: p.text().primary(),
    keyId: p.text(),
    sealKeyId: p.text(),
    keyBlob: p.text(),
    issuedAt: ts(),
    rotateAt: ts(),
    retiredAt: ts().nullable(),
  },
});

export const ENTITIES = [
  RegisterAcademyRow,
  FigureCellRow,
  FigureRunRow,
  AuthorityAuditLineRow,
  AnswerMediaSettingsRow,
  AnswerRecordingRow,
  InspectorDeviceKeyRow,
];
