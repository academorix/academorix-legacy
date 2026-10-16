import { withTenant } from "@academorix/db";
import type { CalendarBreak } from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";
import { settings } from "~encore/clients";

import { createModuleSettings, tenantUuidOf } from "../../lib/module-settings";
import { getOrm } from "./orm";
import { SCHEDULING_DEFAULT_TIME_ZONE } from "./settings-definitions";

/*
 * The academy's zone, season window and breaks are the `scheduling.*` keys of the Settings
 * Service (spec 049, task 9; ./settings-definitions.ts). The academy's former
 * `calendar_settings` row is copied there on its first read and deleted
 * (lib/module-settings.ts).
 */
export interface SeasonWindow {
  seasonId: string | null;
  name: string;
  startsOn: string;
  endsOn: string;
}

export interface CalendarSettings {
  timeZone: string;
  season: SeasonWindow | null;
  breaks: CalendarBreak[];
}

export const settingsStore = createModuleSettings<CalendarSettings>({
  module: "scheduling",
  fields: ["timeZone", "season", "breaks"],
  defaults: () => ({ timeZone: SCHEDULING_DEFAULT_TIME_ZONE, season: null, breaks: [] }),
  port: {
    // Encore wants the client called here, not passed around.
    tenantValuesInternal: (r) => settings.tenantValuesInternal(r),
    importLegacyOverrides: (r) => settings.importLegacyOverrides(r),
  },
  systemActor: "system:scheduling-move",
  // Read on most requests; this service's own writes and `settings-changed` (settings-cache.ts) drop it.
  cache: { ttlMs: 15_000 },
  legacy: {
    async peek(em) {
      const [row] = await em.execute<
        { time_zone: string; season: SeasonWindow | null; breaks: CalendarBreak[] }[]
      >(`SELECT time_zone, season, breaks FROM calendar_settings WHERE tenant_id = ?::uuid`, [
        tenantUuidOf(em),
      ]);
      return row
        ? {
            values: { timeZone: row.time_zone, season: row.season, breaks: row.breaks ?? [] },
            updatedBy: null,
          }
        : null;
    },
    async drop(tenantId) {
      await withTenant(await getOrm(), { tenantID: tenantId }, (own) =>
        own.execute(`DELETE FROM calendar_settings WHERE tenant_id = ?::uuid`, [tenantUuidOf(own)]),
      );
    },
  },
});

/** The academy's effective calendar settings (defaults where nothing is stored). */
export async function calendarSettings(em: EntityManager): Promise<CalendarSettings> {
  return (await settingsStore.read(em)).values;
}

/** Save the whole calendar as `by` (`usr_…`); returns it as stored. */
export async function saveCalendarSettings(
  em: EntityManager,
  next: CalendarSettings,
  by: string,
): Promise<CalendarSettings> {
  const current = await settingsStore.read(em);
  const out = await settingsStore.write(em, current, next, by);
  return out!.values;
}
