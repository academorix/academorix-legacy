import { withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { settings } from "~encore/clients";

import { createModuleSettings, tenantUuidOf } from "../../lib/module-settings";
import type { AcademyDefaults } from "./core";
import { getOrm } from "./orm";
import { NOTIFICATION_DEFAULTS } from "./settings-definitions";

/*
 * The academy's notification defaults are the `notifications.defaults` key of the Settings
 * Service (spec 049, task 9; ./settings-definitions.ts). The academy's former `academy_defaults`
 * row is copied there on its first read and deleted (lib/module-settings.ts). The pipeline
 * reads the defaults for every intent, so each academy's snapshot is kept for 30 s; this
 * service's own writes and a `settings-changed` event (./settings-cache.ts) drop it.
 */
interface Stored {
  defaults: AcademyDefaults;
}

export const defaultsStore = createModuleSettings<Stored>({
  module: "notifications",
  fields: ["defaults"],
  defaults: () => ({ defaults: NOTIFICATION_DEFAULTS as unknown as AcademyDefaults }),
  port: {
    // Encore wants the client called here, not passed around.
    tenantValuesInternal: (r) => settings.tenantValuesInternal(r),
    importLegacyOverrides: (r) => settings.importLegacyOverrides(r),
  },
  systemActor: "system:notifications-move",
  cache: { ttlMs: 30_000 },
  legacy: {
    async peek(em) {
      const [row] = await em.execute<{ settings: Partial<AcademyDefaults> }[]>(
        `SELECT settings FROM academy_defaults WHERE tenant_id = ?::uuid`,
        [tenantUuidOf(em)],
      );
      return row ? { values: { defaults: row.settings }, updatedBy: null } : null;
    },
    async drop(tenantId) {
      await withTenant(await getOrm(), { tenantID: tenantId }, (own) =>
        own.execute(`DELETE FROM academy_defaults WHERE tenant_id = ?::uuid`, [tenantUuidOf(own)]),
      );
    },
  },
});

/** The stored (possibly partial) defaults of the academy; `defaultsFrom` fills the rest. */
export async function storedDefaults(em: EntityManager): Promise<Partial<AcademyDefaults>> {
  return (await defaultsStore.read(em)).values.defaults;
}

/** Save the academy's defaults as `by` (`usr_…`). */
export async function saveDefaults(
  em: EntityManager,
  next: AcademyDefaults,
  by: string,
): Promise<void> {
  const current = await defaultsStore.read(em);
  await defaultsStore.write(em, current, { defaults: next }, by);
}
