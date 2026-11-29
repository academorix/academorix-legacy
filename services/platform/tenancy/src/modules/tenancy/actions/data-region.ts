import { withGlobal } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../../../../../lib/authz";
import { currentRegion } from "../../../../../../lib/env-config";
import { guard } from "../../../../../../lib/errors";
import { enforceResidency, residencyDecision } from "../../../../../../lib/region-cell";
import { TenantRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * The caller's academy's data region (row 20.35), for the AI region rule: Academorix AI steps that
 * reach Claude are for US-region academies only (docs/policies/dpia-ai-agent-addendum.md §1a). The
 * tenant comes from the session, never from the request; an academy that cannot be read answers
 * "unknown", which every reader refuses. Today every academy is `uae` (the UAE environment; the old placeholder `primary` was rewritten to `uae`).
 */
export const academyDataRegion = api(
  { expose: false, auth: true, method: "POST", path: "/internal/tenancy/data-region" },
  async (): Promise<{ region: string }> =>
    guard(async () => {
      const a = tenantCaller();
      const t = await withGlobal(await getOrm(), (em) =>
        em.findOne(TenantRow, { id: a.tenantID as never }),
      );
      return { region: t?.dataRegion ?? "unknown" };
    }),
);

/*
 * ACA-193: the residency check for the caller's academy, over `tenants.data_region`. The same
 * decision the residency guard (lib/region-guard.ts) takes, without its caches: tests and
 * operators ask it directly. `enforce` stands in for the platform setting
 * `platform.residency.enforce` (the guard reads the setting itself).
 */
export const residencyCheck = api(
  { expose: false, auth: true, method: "POST", path: "/internal/tenancy/residency-check" },
  async ({ enforce }: { enforce: boolean }): Promise<{ decision: "allow" | "log" }> =>
    guard(async () => {
      const a = tenantCaller();
      const t = await withGlobal(await getOrm(), (em) =>
        em.findOne(TenantRow, { id: a.tenantID as never }),
      );
      const d = enforceResidency(
        residencyDecision({
          tenantRegion: t?.dataRegion ?? "unknown",
          servedRegion: currentRegion().id,
          enforce,
        }),
      );
      return { decision: d.kind === "log" ? "log" : "allow" };
    }),
);
