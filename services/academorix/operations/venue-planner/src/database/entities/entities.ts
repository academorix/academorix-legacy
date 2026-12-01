import { publicIdPk, publicIdRef, tenantColumns, tenantFilters } from "@academorix/db";
import type { Assumptions, DemandEvidence, PlannedSpace, PlanPlot } from "@academorix/venue-geometry";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

/*
 * planner's tables (both tenant-owned, no global tables). A plan is places, sizes, assumptions
 * and totals: the documents below never hold a person (see plan-input.ts, which validates them
 * before they are stored).
 */

const ts = () => p.datetime().columnType("timestamptz");

/** The stored status words: `opened` is set when the plan becomes a live venue (a later step). */
export type PlanStatus = "draft" | "opened" | "archived";

/** One plan: the plot, the academy's own assumptions and evidence, with an optimistic version. */
export const PlanRow = defineEntity({
  name: "PlanRow",
  tableName: "plans",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("venuePlan"),
    ...tenantColumns(),
    /** The live venue (a scheduling resource) the plan changes; null = a new venue. */
    venueId: publicIdRef("resource").nullable(),
    name: p.text(),
    status: p.text(),
    plot: p.json<PlanPlot>(),
    assumptions: p.json<Partial<Assumptions>>(),
    evidence: p.json<DemandEvidence>(),
    createdBy: publicIdRef("user"),
    updatedBy: publicIdRef("user"),
    createdAt: ts(),
    updatedAt: ts(),
    version: p.integer(),
  },
});

/** A layout option of a plan (A, B or C): its spaces and their sizes in metres. */
export const PlanOptionRow = defineEntity({
  name: "PlanOptionRow",
  tableName: "plan_options",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("venuePlanOption"),
    ...tenantColumns(),
    planId: publicIdRef("venuePlan"),
    key: p.text(),
    label: p.text(),
    spaces: p.json<PlannedSpace[]>(),
  },
});

export const ENTITIES = [PlanRow, PlanOptionRow];
export type Plan = InferEntity<typeof PlanRow>;
export type PlanOption = InferEntity<typeof PlanOptionRow>;
