import { api } from "encore.dev/api";

import { guard } from "#lib/errors";
import { storedCatalogueVersions } from "../../billing/services/billing-catalogue.service";
import { planAppTableFrom, type PlanAppTable } from "../functions/plan-app-table-rule.function";

/*
 * The plan-to-app table in force (PL-5c, ACA-984): the rule is plan-app-table-rule.ts; this file reads
 * the stored catalogue through billing's cached list and answers other services' app gates.
 */

/** The plan-to-app table in force at `now` (cached with the billing catalogue; the code on doubt). */
export async function planAppTable(now: Date = new Date()): Promise<PlanAppTable> {
  return planAppTableFrom(await storedCatalogueVersions(), now);
}

/** The table on the wire (plain strings; the app gate's `CatalogueAnswer`). Ids and kind words only. */
export interface PlanAppTableWire {
  source: string;
  version: number | null;
  addOns: { id: string; perPlan: Record<string, { kind: string }> }[];
}

/** `POST /internal/tenancy/plan-app-table` — the table in force, for the app gate of other services. */
export const planAppTableInternal = api(
  { expose: false, method: "POST", path: "/internal/tenancy/plan-app-table" },
  async (): Promise<PlanAppTableWire> => guard(() => planAppTable()),
);
