import { GOAL_LIMIT_DEFAULT } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { settings } from "~encore/clients";

import { createModuleSettings, tenantUuidOf } from "../../lib/module-settings";
import { getOrm } from "./orm";

/*
 * The academy's development settings — the active-goal limit and the player card's
 * `hideNumbersUnderAge` mirror — are the `development.*` keys of the Settings Service (spec
 * 049, task 9; ./settings-definitions.ts). The academy's former `dev_settings` row is copied
 * there on its first read and deleted (lib/module-settings.ts).
 */
export interface DevSettings {
  goalLimit: number;
  /** null = show numbers for everyone. */
  hideNumbersUnderAge: number | null;
}

/** The stored shape: `hideNumbersUnderAge` 0 = off (a Setting Value is never null). */
interface Stored {
  goalLimit: number;
  hideNumbersUnderAge: number;
}

const toStored = (s: DevSettings): Stored => ({
  goalLimit: s.goalLimit,
  hideNumbersUnderAge: s.hideNumbersUnderAge ?? 0,
});
const fromStored = (s: Stored): DevSettings => ({
  goalLimit: s.goalLimit,
  hideNumbersUnderAge: s.hideNumbersUnderAge > 0 ? s.hideNumbersUnderAge : null,
});

export const settingsStore = createModuleSettings<Stored>({
  module: "development",
  fields: ["goalLimit", "hideNumbersUnderAge"],
  defaults: () => toStored({ goalLimit: GOAL_LIMIT_DEFAULT, hideNumbersUnderAge: null }),
  port: {
    // Encore wants the client called here, not passed around.
    tenantValuesInternal: (r) => settings.tenantValuesInternal(r),
    importLegacyOverrides: (r) => settings.importLegacyOverrides(r),
  },
  systemActor: "system:development-move",
  // Read on most requests; this service's own writes and `settings-changed` (settings-cache.ts) drop it.
  cache: { ttlMs: 15_000 },
  legacy: {
    async peek(em) {
      const [row] = await em.execute<
        { goal_limit: number; hide_numbers_under_age: number | null }[]
      >(`SELECT goal_limit, hide_numbers_under_age FROM dev_settings WHERE tenant_id = ?::uuid`, [
        tenantUuidOf(em),
      ]);
      return row
        ? {
            values: {
              goalLimit: row.goal_limit,
              hideNumbersUnderAge: row.hide_numbers_under_age ?? 0,
            },
            updatedBy: null,
          }
        : null;
    },
    async drop(tenantId) {
      await withTenant(await getOrm(), { tenantID: tenantId }, (own) =>
        own.execute(`DELETE FROM dev_settings WHERE tenant_id = ?::uuid`, [tenantUuidOf(own)]),
      );
    },
  },
});

/** The academy's effective development settings (defaults where nothing is stored). */
export async function devSettings(em: EntityManager): Promise<DevSettings> {
  return fromStored((await settingsStore.read(em)).values);
}

/** Save `patch` as `by` (`usr_…`); returns the settings as they were before the write. */
export async function saveDevSettings(
  em: EntityManager,
  patch: Partial<DevSettings>,
  by: string,
): Promise<{ before: DevSettings; after: DevSettings }> {
  const current = await settingsStore.read(em);
  const next: Partial<Stored> = {
    ...(patch.goalLimit !== undefined ? { goalLimit: patch.goalLimit } : {}),
    ...(patch.hideNumbersUnderAge !== undefined
      ? { hideNumbersUnderAge: patch.hideNumbersUnderAge ?? 0 }
      : {}),
  };
  const after = await settingsStore.write(em, current, next, by);
  return { before: fromStored(current.values), after: fromStored(after!.values) };
}
