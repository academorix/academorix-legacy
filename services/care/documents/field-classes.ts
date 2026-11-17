import { defineFieldClasses } from "@academorix/audit";

/*
 * The data class of every field of documents' entities (platform foundations F7, wave 1: data
 * and a report; nothing reads it at run time). Read by `tools/scripts/field-classes.mjs` into
 * `docs/privacy/field-classes.json`. Keys: the `name` of the entity in `entities.ts`, then the
 * property name.
 *
 * The choices, from the PII table in AGENTS.md. A document about an athlete (type, label, dates,
 * masked number, who uploaded and verified it, rejection) and the athlete's name are personal.
 * Signer name, typed name and the drawn signature are personal. A decline reason on a signature
 * request is free text about a consent or form, so it is special as the stricter choice. The form
 * text of a template version is public (the table says so). The idempotency key of a signature is
 * secret, as in attendance. The device hash and document hash are internal (SHA-256 only).
 */
export const FIELD_CLASSES = defineFieldClasses({
  DocRow: {
    id: "internal",
    tenantId: "internal",
    scopePath: "internal",
    athleteId: "internal",
    state: "internal",
    uploadedAt: "internal",
    fileId: "internal",
    remindersSent: "internal",
    updatedAt: "internal",
    uploadedBy: "internal",
    verifiedBy: "internal",
    verifiedAt: "internal",
    replacedById: "internal",
    athleteName: "personal",
    type: "personal",
    label: "personal",
    expiresOn: "personal",
    uploadedByName: "personal",
    rejection: "personal",
    issuedOn: "personal",
    verifiedByName: "personal",
    numberMasked: "personal",
  },
  TemplateRow: {
    id: "internal",
    tenantId: "internal",
    kind: "internal",
    status: "internal",
    currentVersion: "internal",
    updatedBy: "internal",
    updatedAt: "internal",
    updatedByName: "personal",
  },
  VersionRow: {
    templateId: "internal",
    version: "internal",
    tenantId: "internal",
    validForMonths: "internal",
    requiredForRegistration: "internal",
    createdBy: "internal",
    createdAt: "internal",
    title: "public",
    body: "public",
  },
  RequestRow: {
    id: "internal",
    tenantId: "internal",
    templateId: "internal",
    templateVersion: "internal",
    athleteId: "internal",
    signerUserIds: "internal",
    status: "internal",
    requestedBy: "internal",
    requestedAt: "internal",
    dueOn: "internal",
    validUntil: "internal",
    updatedAt: "internal",
    athleteName: "personal",
    requestedByName: "personal",
    declineReason: "special",
  },
  SignatureRow: {
    requestId: "internal",
    tenantId: "internal",
    signerUserId: "internal",
    signedAt: "internal",
    documentHash: "internal",
    deviceHash: "internal",
    fileId: "internal",
    signerName: "personal",
    typedName: "personal",
    drawnSvgPath: "personal",
    signKey: "secret",
  },
});
