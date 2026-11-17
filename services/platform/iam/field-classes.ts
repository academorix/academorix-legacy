import { defineFieldClasses } from "@academorix/audit";

/*
 * The data class of every field of iam's entities (platform foundations F7, wave 1: data and
 * a report; nothing reads it at run time). Read by `tools/scripts/field-classes.mjs` into
 * `docs/privacy/field-classes.json`. Keys: the `name` of the entity in `entities.ts`, then the
 * property name.
 * A grant's note is free text that may name people (AGENTS.md says internal, keep them factual);
 * the stricter class, personal, is used. User ids, roles and scope paths are internal.
 */
export const FIELD_CLASSES = defineFieldClasses({
  GrantRow: {
    id: "internal",
    tenantId: "internal",
    scopeId: "internal",
    scopePath: "internal",
    subjectUserId: "internal",
    role: "internal",
    permission: "internal",
    conditions: "internal",
    startsAt: "internal",
    expiresAt: "internal",
    note: "personal",
    createdBy: "internal",
    createdAt: "internal",
    updatedAt: "internal",
    revokedAt: "internal",
    revokedBy: "internal",
    originAccountId: "internal",
  },
  GrantVersion: {
    tenantId: "internal",
    userId: "internal",
    version: "internal",
  },
  CustomRoleRow: {
    id: "internal",
    tenantId: "internal",
    name: "internal",
    description: "internal",
    groups: "internal",
    permissions: "internal",
    createdBy: "internal",
    updatedBy: "internal",
    createdAt: "internal",
    updatedAt: "internal",
  },
});
