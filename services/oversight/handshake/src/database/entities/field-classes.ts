import { defineFieldClasses } from "@academorix/audit";

/*
 * The data class of every field of handshake's entities (read by `packages/academorix/cli/src/core/scripts/gen/field-classes.script.mjs` into
 * `apps/academorix/docs/src/internal/privacy/field-classes.json`; nothing reads it at run time). Personal: the licence contact's
 * address and the academy representative's name as given. Secret: what a code or the public token is
 * derived from or checked against (the nonce, the token's SHA-256, the contact code's HMAC). The rest are
 * ids, words from closed lists and times; the presence proof is a yes / no, its ids and its time (ACA-1975),
 * never a signature or anything biometric.
 */
export const FIELD_CLASSES = defineFieldClasses({
  HandshakeRow: {
    id: "internal",
    authorityId: "internal",
    inspectorId: "internal",
    inspectionId: "internal",
    phase: "internal",
    academyRef: "internal",
    academyTenantId: "internal",
    nonce: "secret",
    tokenHash: "secret",
    state: "internal",
    failedAttempts: "internal",
    createdAt: "internal",
    expiresAt: "internal",
    confirmedAt: "internal",
    confirmedBy: "internal",
    confirmedVia: "internal",
    representativeRole: "internal",
    representativeName: "personal",
    tokenUsedAt: "internal",
    presenceProofId: "internal",
    presenceMethod: "internal",
    presenceVerified: "internal",
    presenceDeviceId: "internal",
    presenceAt: "internal",
  },
  ContactCodeRow: {
    id: "internal",
    handshakeId: "internal",
    codeHash: "secret",
    createdAt: "internal",
    expiresAt: "internal",
    usedAt: "internal",
  },
  LicenceContactRow: {
    authorityId: "internal",
    academyRef: "internal",
    email: "personal",
    language: "internal",
    updatedBy: "internal",
    updatedAt: "internal",
  },
});
