import { defineFieldClasses } from "@academorix/audit";

/*
 * The data class of every field of identity's entities (platform foundations F7, wave 1: data and
 * a report; nothing reads it at run time). Read by `tools/scripts/field-classes.mjs` into
 * `docs/privacy/field-classes.json`. Keys: the `name` of the entity in `entities.ts`, then the
 * property name.
 * Only the person and membership tables are declared here; the Better Auth tables (user, account,
 * session, passkey, two factor) are not entities of this file. Given and family name are personal;
 * a membership is internal.
 */
export const FIELD_CLASSES = defineFieldClasses({
  PersonRow: {
    id: "internal",
    givenName: "personal",
    familyName: "personal",
    createdAt: "internal",
  },
  MembershipRow: {
    id: "internal",
    tenantId: "internal",
    userId: "internal",
    personas: "internal",
    status: "internal",
    lastActiveAt: "internal",
    factorGraceStartedAt: "internal",
    createdAt: "internal",
  },
});
