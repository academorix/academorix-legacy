import { withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { config } from "~encore/clients";

import { requirePermission, tenantCaller } from "../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { canSeeSaved, needView } from "./endpoints.action";
import { SavedReportRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * The reports half of the layout overview (G5, ACA-1249): how many saved reports the academy shares
 * with every member (the Reports page's shared views). One count, never a name, filter or owner.
 *
 * Gates, in this order, before anything is read: the `console.layoutOverview` capability flag (off
 * everywhere until an operator turns it on; only an answer from the flag store opens it), then
 * `reports.view` (the reports module's own rule) and `settings.tenant.edit` on the academy (the
 * owners and admins the overview is for). The reports module is on everywhere and takes no
 * override (flags.gates.ts), so it has no gate call of its own here. The academy is the session's:
 * the request takes no academy or scope, and the read runs under the academy's RLS.
 */

/** The capability flag behind the overview (the settings half reads the same one). */
export const LAYOUT_OVERVIEW_FLAG = "console.layoutOverview";

/** The stable refusal code while the flag is off for the caller's academy. */
export const LAYOUT_OVERVIEW_OFF_CODE = "reports_layout_overview_off";

export interface SavedReportSummaryWire {
  /** Saved reports shared with every member that the caller may open. */
  shared: number;
}

/** Refuses with `failed_precondition` unless the flag store says the overview is on. */
async function requireOverviewFlag(): Promise<void> {
  // A flag store that can't be read keeps it closed.
  const on = await config.capabilityFlag({ key: LAYOUT_OVERVIEW_FLAG }).then(
    (f) => f.on && f.source === "store",
    () => false,
  );
  if (!on)
    throw coded.failedPrecondition(
      LAYOUT_OVERVIEW_OFF_CODE,
      "The layout overview isn't switched on for this academy",
    );
}

/** `GET /reports/saved/summary`: the count of the academy's shared saved reports. */
export const savedReportSummary = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/reports/saved/summary" },
  async (): Promise<SavedReportSummaryWire> =>
    guard(async () => {
      const a = tenantCaller();
      await requireOverviewFlag();
      needView(a);
      requirePermission(a, "settings.tenant.edit", null);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const rows = await em.find(SavedReportRow, { shared: true });
        return { shared: rows.filter((x) => canSeeSaved(a, x)).length };
      });
    }),
);
