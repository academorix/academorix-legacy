import { publicIdPk, publicIdRef, tenantColumns, tenantFilters } from "@academorix/db";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

const ts = () => p.datetime().columnType("timestamptz");
const textArray = () => p.array().columnType("text[]").defaultRaw("'{}'");

export interface RejectionJson {
  rejectedBy: string;
  rejectedByName: string;
  rejectedAt: string;
  reason: string;
}

export const DocRow = defineEntity({
  name: "DocRow",
  tableName: "doc_records",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("document"),
    ...tenantColumns(),
    scopePath: p.text(),
    athleteId: publicIdRef("athlete"),
    athleteName: p.text(),
    type: p.text(),
    label: p.text().nullable(),
    expiresOn: p.text().nullable(),
    state: p.text(),
    uploadedByName: p.text(),
    uploadedAt: ts(),
    rejection: p.json<RejectionJson | null>().nullable(),
    fileId: publicIdRef("file").nullable(),
    remindersSent: p.json<number[]>().defaultRaw("'[]'"),
    updatedAt: ts(),
    issuedOn: p.text().nullable(),
    uploadedBy: publicIdRef("user").nullable(),
    verifiedBy: publicIdRef("user").nullable(),
    verifiedByName: p.text().nullable(),
    verifiedAt: ts().nullable(),
    numberMasked: p.text().nullable(),
    replacedById: publicIdRef("document").nullable(),
  },
});

export const TemplateRow = defineEntity({
  name: "TemplateRow",
  tableName: "templates",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("documentTemplate"),
    ...tenantColumns(),
    kind: p.text(),
    status: p.text(),
    currentVersion: p.integer(),
    updatedBy: publicIdRef("user"),
    updatedByName: p.text(),
    updatedAt: ts(),
  },
});

export const VersionRow = defineEntity({
  name: "VersionRow",
  tableName: "template_versions",
  filters: tenantFilters(),
  properties: {
    templateId: publicIdPk("documentTemplate").fieldName("template_id"),
    version: p.integer().primary(),
    ...tenantColumns(),
    title: p.text(),
    body: p.text(),
    validForMonths: p.integer().nullable(),
    requiredForRegistration: p.boolean(),
    createdBy: publicIdRef("user"),
    createdAt: ts(),
  },
});

export const RequestRow = defineEntity({
  name: "RequestRow",
  tableName: "signature_requests",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("signatureRequest"),
    ...tenantColumns(),
    templateId: publicIdRef("documentTemplate"),
    templateVersion: p.integer(),
    athleteId: publicIdRef("athlete"),
    athleteName: p.text(),
    signerUserIds: textArray(),
    status: p.text(),
    requestedBy: publicIdRef("user"),
    requestedByName: p.text(),
    requestedAt: ts(),
    dueOn: p.text().nullable(),
    declineReason: p.text().nullable(),
    validUntil: p.text().nullable(),
    updatedAt: ts(),
  },
});

export const SignatureRow = defineEntity({
  name: "SignatureRow",
  tableName: "signatures",
  filters: tenantFilters(),
  properties: {
    requestId: publicIdPk("signatureRequest").fieldName("request_id"),
    ...tenantColumns(),
    signerUserId: publicIdRef("user"),
    signerName: p.text(),
    typedName: p.text(),
    drawnSvgPath: p.text(),
    signedAt: ts(),
    documentHash: p.text(),
    deviceHash: p.text().nullable(),
    fileId: publicIdRef("file").nullable(),
    /** The signDocument Idempotency-Key, so a retry replays this signature (cache replay is best effort). */
    signKey: p.text().nullable(),
  },
});

export const ENTITIES = [DocRow, TemplateRow, VersionRow, RequestRow, SignatureRow];
export type Doc = InferEntity<typeof DocRow>;
export type Template = InferEntity<typeof TemplateRow>;
export type Version = InferEntity<typeof VersionRow>;
export type Request_ = InferEntity<typeof RequestRow>;
export type SignatureEntity = InferEntity<typeof SignatureRow>;
