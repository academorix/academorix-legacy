import { withGlobal } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { TenantRow } from "./entities";
import { getOrm } from "./orm";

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
