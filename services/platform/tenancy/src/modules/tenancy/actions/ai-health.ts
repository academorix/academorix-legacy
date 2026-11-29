import { tryFromPublicId, withGlobal } from "@academorix/db";
import { api } from "encore.dev/api";

import { guard, coded } from "../../../../../../lib/errors";
import { TenantRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { readRollup } from "./rollups";

/*
 * One academy's roll-up counts for the operator's AI health summary (phase 4, plan ai-full-scope
 * §2 "academy health from roll-ups (counts)"). Internal: support serves the operator endpoint
 * (operator flag + roster + `ai.operator.assist`) and calls this. Counts and integer minor units
 * only — no person, no record, and never the safeguarding count (that is for the academy's own
 * owners and admins).
 */

export interface AcademyHealthCountsWire {
  tenantId: string;
  currency: string;
  activeAthletes: number;
  overdueInvoices: number;
  overdueMinor: number;
  collected30dMinor: number;
  refreshedAt: string | null;
}

export const academyHealthCounts = api(
  { expose: false, method: "POST", path: "/internal/tenancy/academy-health-counts" },
  async (req: { tenantId: string }): Promise<AcademyHealthCountsWire> =>
    guard(async () => {
      if (!tryFromPublicId("tenant", req.tenantId))
        throw coded.notFound("tenancy_academy_not_found", "academy not found");
      const t = await withGlobal(await getOrm(), (em) =>
        em.findOne(TenantRow, { id: req.tenantId as never }),
      );
      if (!t) throw coded.notFound("tenancy_academy_not_found", "academy not found");
      const r = await readRollup(t);
      return {
        tenantId: req.tenantId,
        currency: r.currency,
        activeAthletes: r.activeAthletes,
        overdueInvoices: r.overdueInvoices,
        overdueMinor: Number(r.overdueMinor),
        collected30dMinor: Number(r.collected30dMinor),
        refreshedAt: r.refreshedAt ? r.refreshedAt.toISOString() : null,
      };
    }),
);
