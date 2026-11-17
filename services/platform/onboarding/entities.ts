// Academorix file contract:
// Purpose: entities, part of this unit.
// Boundary: what entities declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import type { DraftEnvelope, StepAnswers, StepId } from "@academorix/domain";
import { publicIdPk, publicIdRef, tenantColumns, tenantFilters } from "@academorix/db";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

/* onboarding's tables (see migrations/1_onboarding.up.sql). */

const ts = () => p.datetime().columnType("timestamptz");

export const JourneyRunRow = defineEntity({
  name: "JourneyRunRow",
  tableName: "journey_runs",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("onboardingRun"),
    ...tenantColumns(),
    /** Null for the academy journey (one run per academy). */
    userId: publicIdRef("user").nullable(),
    journey: p.text(),
    status: p.text(),
    currentStep: p.text().nullable(),
    /** The step on screen when the member last left (resume); never moves the run. */
    lastStep: p.text().nullable(),
    completedSteps: p.json<StepId[]>(),
    skippedSteps: p.json<StepId[]>(),
    answers: p.json<Partial<Record<StepId, StepAnswers>>>(),
    draft: p.json<DraftEnvelope>().nullable(),
    deferredAt: ts().nullable(),
    startedAt: ts().nullable(),
    completedAt: ts().nullable(),
    createdAt: ts(),
    updatedAt: ts(),
  },
});

export const SampleLoadRow = defineEntity({
  name: "SampleLoadRow",
  tableName: "sample_loads",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("sampleLoad"),
    ...tenantColumns(),
    size: p.text(),
    status: p.text(),
    counts: p.json<Record<string, number>>(),
    removedCounts: p.json<Record<string, number>>().nullable(),
    error: p.text().nullable(),
    loadedBy: publicIdRef("user"),
    loadedAt: ts(),
    removedAt: ts().nullable(),
  },
});

export type JourneyRun = InferEntity<typeof JourneyRunRow>;
export type SampleLoad = InferEntity<typeof SampleLoadRow>;
