import { summariseLayout } from "@academorix/domain";
import { api } from "encore.dev/api";
import { config } from "~encore/clients";

import { requirePermission, tenantCaller } from "../../../../../service-kit/authz";
import { coded, guard } from "../../../../../service-kit/errors";
import { effectiveSet } from "../functions/read.function";
import type { EffectiveEntryWire } from "../functions/wire.function";

/*
 * The layout overview (G5, ACA-1249): what the caller's academy changed from the standard console,
 * as counts. Read from the academy's own (tenant scope) values of the three layout keys and summed
 * by `summariseLayout` in @academorix/domain; ids and counts only, never a view's label or filters.
 *
 * Gates, in this order, before anything is read:
 *   1. the `console.layoutOverview` capability flag (off everywhere until an operator turns it on;
 *      only an answer read from the flag store opens it, the module gate's fail-closed rule);
 *   2. `settings.tenant.edit` on the academy: the owners and admins who set the academy's
 *      defaults (the same permission those three keys take for a tenant write).
 * The settings service is not a module of its own, so the flag is its gate; the reports half
 * (`reports.savedReportSummary`) also sits behind the reports module.
 * Tenant and scope come from AuthData only: the request takes no academy, scope or role.
 */

/** The capability flag behind the page and both reads. */
export const LAYOUT_OVERVIEW_FLAG = "console.layoutOverview";

/** The stable refusal code while the flag is off for the caller's academy. */
export const LAYOUT_OVERVIEW_OFF_CODE = "settings_layout_overview_off";

/** The keys the overview counts. */
export const LAYOUT_OVERVIEW_KEYS = {
  sharedViews: "tables.sharedViews",
  dashboards: "dashboard.layouts",
  roleDefaults: "appearance.layout.roleDefaults",
};

export interface LayoutOverviewListWire {
  table: string;
  views: number;
  hasDefault: boolean;
}

export interface LayoutOverviewDashboardWire {
  id: string;
  widgets: number;
}

export interface LayoutOverviewRoleWire {
  role: string;
  hidden: number;
  topbar: number;
  sections: string[];
  pages: Record<string, string[]>;
}

export interface LayoutOverviewWire {
  /** Every view the academy shares, on every list. */
  views: number;
  /** Lists with at least one shared view, by list id. */
  lists: LayoutOverviewListWire[];
  /** Dashboards with an academy default layout, by dashboard id. */
  dashboards: LayoutOverviewDashboardWire[];
  /** Widgets on those dashboards. */
  widgets: number;
  /** Console roles with a saved starting layout, by role key. */
  roles: LayoutOverviewRoleWire[];
}

/**
 * The academy's own value of `key`: the value stored at the tenant scope, else `undefined` (the
 * built-in default, which is "nothing changed"). A value inherited from elsewhere never counts.
 */
export function academyValue(entries: readonly EffectiveEntryWire[], key: string): unknown {
  const e = entries.find((x) => x.key === key);
  return e && e.source === "tenant" && e.overridden ? e.value : undefined;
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

/** `GET /settings/overview/layout`: the counts of the academy's layout changes. */
export const layoutOverview = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/settings/overview/layout" },
  async (): Promise<LayoutOverviewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await requireOverviewFlag();
      requirePermission(a, "settings.tenant.edit", null);
      const set = await effectiveSet(a, { scope: "tenant" });
      return summariseLayout({
        sharedViews: academyValue(set.entries, LAYOUT_OVERVIEW_KEYS.sharedViews),
        dashboards: academyValue(set.entries, LAYOUT_OVERVIEW_KEYS.dashboards),
        roleDefaults: academyValue(set.entries, LAYOUT_OVERVIEW_KEYS.roleDefaults),
      });
    }),
);
