import { defineFieldClasses } from "@academorix/audit";

/*
 * The data class of every field of onboarding's entities (platform foundations F7, wave 1: data and
 * a report; nothing reads it at run time). Read by `tools/scripts/field-classes.mjs` into
 * `docs/privacy/field-classes.json`. Keys: the `name` of the entity in `entities.ts`, then the
 * property name.
 * Step answers and the draft can hold branch and team names and invitee names and emails
 * (AGENTS.md): personal. Everything else is ids, states and counts.
 */
export const FIELD_CLASSES = defineFieldClasses({
  JourneyRunRow: {
    id: "internal",
    tenantId: "internal",
    userId: "internal",
    journey: "internal",
    status: "internal",
    currentStep: "internal",
    lastStep: "internal",
    completedSteps: "internal",
    skippedSteps: "internal",
    answers: "personal",
    draft: "personal",
    deferredAt: "internal",
    startedAt: "internal",
    completedAt: "internal",
    createdAt: "internal",
    updatedAt: "internal",
  },
  SampleLoadRow: {
    id: "internal",
    tenantId: "internal",
    size: "internal",
    status: "internal",
    counts: "internal",
    removedCounts: "internal",
    error: "internal",
    loadedBy: "internal",
    loadedAt: "internal",
    removedAt: "internal",
  },
});
