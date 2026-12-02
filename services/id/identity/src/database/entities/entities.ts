import { publicIdPk, publicIdRef, tenantColumns } from "@academorix/db";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

/**
 * A person across academies (per_…). Global by design: one parent, many children, several
 * academies. Code enforces the boundary (a person is read by its own user or through a
 * membership in the caller's tenant).
 */
export const PersonRow = defineEntity({
  name: "PersonRow",
  tableName: "persons",
  properties: {
    id: publicIdPk("person"),
    givenName: p.text(),
    familyName: p.text(),
    createdAt: p.datetime().columnType("timestamptz"),
  },
});

/**
 * A user's membership of an academy. RLS: visible inside its tenant, and to its own user
 * (the tenant switcher and the switch-tenant check run before a tenant is active).
 */
export const MembershipRow = defineEntity({
  name: "MembershipRow",
  tableName: "memberships",
  properties: {
    id: publicIdPk("tenantMember"),
    ...tenantColumns(),
    userId: publicIdRef("user"),
    personas: p.array().columnType("text[]").defaultRaw("'{}'"),
    status: p.text(),
    lastActiveAt: p.datetime().columnType("timestamptz").nullable(),
    /** When the academy's Security Policy first required a second factor of this member. */
    factorGraceStartedAt: p.datetime().columnType("timestamptz").nullable(),
    createdAt: p.datetime().columnType("timestamptz"),
    /** ACA-2773 (migration 47): when the membership ended (removed, left or deprovisioned). */
    endedAt: p.datetime().columnType("timestamptz").nullable(),
    /** Who ended it (`usr_…`); for a directory deprovisioning, the person themself. */
    endedBy: p.text().nullable(),
    /** removed | left | deprovisioned | account_deleted (academy-removal-rule.ts). */
    endCause: p.text().nullable(),
    /**
     * ACA-2773 D2 (migration 48): who ended it, academy | organization. One the academy ended is
     * never made active again by an organization's sync (addMembership `organization`).
     */
    endedVia: p.text().nullable(),
  },
  uniques: [{ properties: ["tenantId", "userId"], name: "memberships_tenant_user_key" }],
});

export type Membership = InferEntity<typeof MembershipRow>;
