import { defineFieldClasses } from "@academorix/audit";

/*
 * The data class of every field of medical's entities (platform foundations F7, wave 1: data and
 * a report; nothing reads it at run time). Read by `packages/academorix/cli/src/core/scripts/gen/field-classes.script.mjs` into
 * `apps/academorix/help/src/internal/privacy/field-classes.json`. Keys: the `name` of the entity in `entities.ts`, then the
 * property name. Every table here is special category (see AGENTS.md): the card, profile,
 * clinical notes, injuries and clearances are `special`; only ids, tenant columns, versions and
 * timestamps of who saved what are `internal`.
 */
export const FIELD_CLASSES = defineFieldClasses({
  CardPromptRow: {
    athleteId: "internal",
    tenantId: "internal",
    state: "internal",
    answeredBy: "internal",
    answeredAt: "internal",
    remindAt: "internal",
  },
  CardRow: {
    athleteId: "internal",
    tenantId: "internal",
    allergies: "special",
    conditions: "special",
    medications: "special",
    emergencyContacts: "special",
    bloodType: "special",
    version: "internal",
    alertRule: "internal",
    updatedAt: "internal",
    updatedBy: "internal",
  },
  ProfileRow: {
    athleteId: "internal",
    tenantId: "internal",
    immunisations: "special",
    emergencyPlan: "special",
    version: "internal",
    alertRule: "internal",
    updatedAt: "internal",
    updatedBy: "internal",
  },
  ClinicalRow: {
    athleteId: "internal",
    tenantId: "internal",
    notes: "special",
    updatedAt: "internal",
    updatedBy: "internal",
  },
  InjuryRow: {
    id: "internal",
    tenantId: "internal",
    athleteId: "internal",
    label: "special",
    occurredOn: "special",
    incidentId: "internal",
    status: "special",
    resolvedBy: "internal",
    resolvedOn: "internal",
    recordedBy: "internal",
    recordedAt: "internal",
  },
  InjuryEntryRow: {
    id: "internal",
    tenantId: "internal",
    injuryId: "internal",
    kind: "special",
    body: "special",
    fileId: "special",
    enteredOn: "special",
    recordedBy: "internal",
    recordedAt: "internal",
  },
  ClearanceRow: {
    id: "internal",
    tenantId: "internal",
    athleteId: "internal",
    kind: "special",
    outcome: "special",
    restrictions: "special",
    issuedOn: "internal",
    expiresOn: "internal",
    issuedBy: "internal",
    issuedByName: "personal",
    reference: "special",
    injuryId: "internal",
    recordedAt: "internal",
  },
  ClearanceReminderRow: {
    id: "internal",
    tenantId: "internal",
    clearanceId: "internal",
    step: "internal",
    sentAt: "internal",
  },
});
