import { withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { settings } from "~encore/clients";

import { createModuleSettings, tenantUuidOf, type ModuleSnapshot } from "../../lib/module-settings";
import { getOrm } from "./orm";
import { FACILITIES_DEFAULT_CURRENCY } from "./settings-definitions";

/*
 * The academy switch for app booking and the billing currency prices must use are the
 * `facilities.*` keys of the Settings Service (spec 049, task 9; ./settings-definitions.ts).
 * The academy's former `facility_settings` row is copied there on its first read and deleted
 * (lib/module-settings.ts).
 */
export interface FacilitySettings {
  publicBookingEnabled: boolean;
  /** ISO 4217; prices must use it. */
  currency: string;
}

export const settingsStore = createModuleSettings<FacilitySettings>({
  module: "facilities",
  fields: ["publicBookingEnabled", "currency"],
  defaults: () => ({ publicBookingEnabled: false, currency: FACILITIES_DEFAULT_CURRENCY }),
  port: {
    // Encore wants the client called here, not passed around.
    tenantValuesInternal: (r) => settings.tenantValuesInternal(r),
    importLegacyOverrides: (r) => settings.importLegacyOverrides(r),
  },
  systemActor: "system:facilities-move",
  // Read on most requests; this service's own writes and `settings-changed` (settings-cache.ts) drop it.
  cache: { ttlMs: 15_000 },
  legacy: {
    async peek(em) {
      const [row] = await em.execute<{ public_booking_enabled: boolean; currency: string }[]>(
        `SELECT public_booking_enabled, currency FROM facility_settings WHERE tenant_id = ?::uuid`,
        [tenantUuidOf(em)],
      );
      return row
        ? {
            values: { publicBookingEnabled: row.public_booking_enabled, currency: row.currency },
            updatedBy: null,
          }
        : null;
    },
    async drop(tenantId) {
      await withTenant(await getOrm(), { tenantID: tenantId }, (own) =>
        own.execute(`DELETE FROM facility_settings WHERE tenant_id = ?::uuid`, [tenantUuidOf(own)]),
      );
    },
  },
});

/** The academy's effective facility settings (defaults where nothing is stored). */
export async function facilitySettings(em: EntityManager): Promise<FacilitySettings> {
  return (await settingsStore.read(em)).values;
}

/** Save `patch` as `by` (`usr_…`); returns the settings after the write. */
export async function saveFacilitySettings(
  em: EntityManager,
  patch: Partial<FacilitySettings>,
  by: string,
): Promise<FacilitySettings> {
  const current: ModuleSnapshot<FacilitySettings> = await settingsStore.read(em);
  const out = await settingsStore.write(em, current, patch, by);
  return out!.values;
}
