import { defineEntity, p } from "@mikro-orm/core";

/*
 * handshake's tables (migration 1). Global by design and enforced in code (see the migration and
 * AGENTS.md): no tenant filter, every statement in store.ts names the caller's authority, the caller's
 * active academy or a token hash. The store writes through `em.execute` inside `withGlobal`.
 */

const ts = () => p.datetime().columnType("timestamptz");

/** One handshake: an inspector's code for one phase of one visit to one academy. */
export const HandshakeRow = defineEntity({
  name: "HandshakeRow",
  tableName: "inspection_handshakes",
  properties: {
    id: p.uuid().primary(),
    authorityId: p.text(),
    inspectorId: p.text(),
    inspectionId: p.text(),
    phase: p.text(),
    academyRef: p.text(),
    academyTenantId: p.uuid().nullable(),
    nonce: p.text(),
    tokenHash: p.text(),
    state: p.text(),
    failedAttempts: p.integer(),
    createdAt: ts(),
    expiresAt: ts(),
    confirmedAt: ts().nullable(),
    confirmedBy: p.text().nullable(),
    confirmedVia: p.text().nullable(),
    representativeRole: p.text().nullable(),
    representativeName: p.text().nullable(),
    tokenUsedAt: ts().nullable(),
    // The confirming person's presence proof (migration 2, ACA-1975): spent through the workforce contract.
    presenceProofId: p.text().nullable(),
    presenceMethod: p.text().nullable(),
    presenceVerified: p.boolean().nullable(),
    presenceDeviceId: p.text().nullable(),
    presenceAt: ts().nullable(),
  },
});

/** A one-time code sent to the licence contact (its HMAC only). */
export const ContactCodeRow = defineEntity({
  name: "ContactCodeRow",
  tableName: "handshake_contact_codes",
  properties: {
    id: p.uuid().primary(),
    handshakeId: p.uuid(),
    codeHash: p.text(),
    createdAt: ts(),
    expiresAt: ts(),
    usedAt: ts().nullable(),
  },
});

/** The contact on an academy's licence, kept by its authority. */
export const LicenceContactRow = defineEntity({
  name: "LicenceContactRow",
  tableName: "licence_contacts",
  properties: {
    authorityId: p.text().primary(),
    academyRef: p.text().primary(),
    email: p.text(),
    language: p.text(),
    updatedBy: p.text(),
    updatedAt: ts(),
  },
});

export const ENTITIES = [HandshakeRow, ContactCodeRow, LicenceContactRow];
