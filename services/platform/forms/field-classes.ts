import { defineFieldClasses } from "@academorix/audit";

/*
 * The data class of every field of forms's entities (platform foundations F7, wave 1: data and
 * a report; nothing reads it at run time). Read by `tools/scripts/field-classes.mjs` into
 * `docs/privacy/field-classes.json`. Keys: the `name` of the entity in `entities.ts`, then the
 * property name.
 * Form definitions are academy-authored content with no personal data expected (AGENTS.md); the
 * rest is ids, versions and timestamps.
 */
export const FIELD_CLASSES = defineFieldClasses({
  FormDefinitionRow: {
    id: "internal",
    tenantId: "internal",
    formKey: "internal",
    version: "internal",
    status: "internal",
    document: "internal",
    submitTarget: "internal",
    createdBy: "internal",
    createdAt: "internal",
    updatedAt: "internal",
    publishedBy: "internal",
    publishedAt: "internal",
  },
  FormAssignmentRow: {
    tenantId: "internal",
    target: "internal",
    formKey: "internal",
    updatedBy: "internal",
    updatedAt: "internal",
  },
});
