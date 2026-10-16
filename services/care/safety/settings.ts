import {
  DEFAULT_AUTONOMY_POLICY,
  DEFAULT_PICKUP_POLICY,
  DEFAULT_RATIO_RULES,
  type AutonomyPolicy,
  type PickupPolicy,
  type RatioRule,
} from "@academorix/domain";
import { withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { settings } from "~encore/clients";

import { createModuleSettings, tenantUuidOf } from "../../lib/module-settings";
import { getOrm } from "./orm";

/*
 * The academy's safety policy — ratio rules, pickup policy, autonomy bands, region — is the
 * `safety.*` keys of the Settings Service (spec 049, task 9; ./settings-definitions.ts). The
 * academy's former `safety_settings` row is copied there on its first read and deleted
 * (lib/module-settings.ts). No special-category data lives here.
 */
export interface Settings {
  ratioRules: RatioRule[];
  pickupPolicy: PickupPolicy;
  autonomy: AutonomyPolicy[];
  region: string;
}

const defaults = (): Settings => ({
  ratioRules: [...DEFAULT_RATIO_RULES],
  pickupPolicy: { ...DEFAULT_PICKUP_POLICY },
  autonomy: [DEFAULT_AUTONOMY_POLICY],
  region: "default",
});

export const settingsStore = createModuleSettings<Settings>({
  module: "safety",
  fields: ["ratioRules", "pickupPolicy", "autonomy", "region"],
  defaults,
  port: {
    // Encore wants the client called here, not passed around.
    tenantValuesInternal: (r) => settings.tenantValuesInternal(r),
    importLegacyOverrides: (r) => settings.importLegacyOverrides(r),
  },
  systemActor: "system:safety-move",
  // Read on most requests; this service's own writes and `settings-changed` (settings-cache.ts) drop it.
  cache: { ttlMs: 15_000 },
  legacy: {
    async peek(em) {
      const [row] = await em.execute<
        {
          ratio_rules: RatioRule[];
          pickup_policy: PickupPolicy;
          autonomy: AutonomyPolicy[];
          region: string;
        }[]
      >(
        `SELECT ratio_rules, pickup_policy, autonomy, region FROM safety_settings
          WHERE tenant_id = ?::uuid`,
        [tenantUuidOf(em)],
      );
      return row
        ? {
            values: {
              ratioRules: row.ratio_rules,
              pickupPolicy: row.pickup_policy,
              autonomy: row.autonomy,
              region: row.region,
            },
            updatedBy: null,
          }
        : null;
    },
    async drop(tenantId) {
      await withTenant(await getOrm(), { tenantID: tenantId }, (own) =>
        own.execute(`DELETE FROM safety_settings WHERE tenant_id = ?::uuid`, [tenantUuidOf(own)]),
      );
    },
  },
});

/** The academy's effective safety policy (defaults where nothing is stored). */
export async function readSettings(em: EntityManager): Promise<Settings> {
  return (await settingsStore.read(em)).values;
}

/** Save `next` as `by` (`usr_…`): only the fields that differ from `before` are written. */
export async function writeSettings(
  em: EntityManager,
  before: Settings,
  next: Settings,
  by: string,
): Promise<void> {
  await settingsStore.write(
    em,
    { values: before, version: 0, updatedBy: null, updatedAt: null },
    next,
    by,
  );
}
