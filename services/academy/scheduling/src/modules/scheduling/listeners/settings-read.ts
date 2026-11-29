import { fromPublicId, withTenant } from "@academorix/db";
import type { CalendarBreak } from "@academorix/domain";
import { Subscription } from "encore.dev/pubsub";
import { settings } from "~encore/clients";

import { legacySettingsDeleteOn, unsavedLegacyRows } from "../../../../../../lib/legacy-settings";
import { settingsChanged } from "../../../../../../platform/settings/src/infra/topics";
import type { SeasonWindow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { DEFAULT_CALENDAR_TIME_ZONE } from "../functions/settings-definitions";

/*
 * scheduling's `calendar.*` Setting Values (spec 049, row 2.8h): the academy's zone, current
 * season window and term breaks — formerly the `calendar_settings` row. Read with the academy's
 * own id (`tenantValuesInternal`: feeds and reminder jobs have no member behind them), cached per
 * tenant for a minute, dropped when `settings-changed` arrives, the last answer served while the
 * Settings Service is unreachable. Written by `PUT /schedule/calendar` as the saving member.
 *
 * The data move: an academy's former row is copied into Setting Values on its first read or write
 * and then deleted. The copy leaves an equal value alone (settings' `importLegacyOverrides`), and
 * the row is gone after the first move, so a later read never imports it over a value saved since.
 */

export const CALENDAR_KEYS = {
  timeZone: "calendar.timeZone",
  season: "calendar.season",
  breaks: "calendar.breaks",
} as const;

export interface CalendarSettings {
  timeZone: string;
  season: SeasonWindow | null;
  breaks: CalendarBreak[];
}

const FRESH_MS = 60_000;
const cache = new Map<string, { at: number; value: CalendarSettings }>();
const moved = new Set<string>();

export const _schedulingSettingsCache = new Subscription(
  settingsChanged,
  "scheduling-settings-cache",
  {
    handler: async (e) => {
      if (e.tenantId === null) cache.clear();
      else cache.delete(e.tenantId);
    },
  },
);

/** Copy the academy's former `calendar_settings` row into Setting Values, then drop it. */
export async function moveLegacyCalendar(tenantId: string): Promise<void> {
  if (moved.has(tenantId)) return;
  const uuid = fromPublicId("tenant", tenantId);
  const orm = await getOrm();
  const [row] = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute<{ time_zone: string; season: SeasonWindow | null; breaks: CalendarBreak[] }[]>(
      `SELECT time_zone, season, breaks FROM calendar_settings WHERE tenant_id = ?::uuid`,
      [uuid],
    ),
  );
  if (row) {
    const all = [
      { layer: "tenant" as const, tenantId, key: CALENDAR_KEYS.timeZone, value: row.time_zone },
      ...(row.season
        ? [{ layer: "tenant" as const, tenantId, key: CALENDAR_KEYS.season, value: row.season }]
        : []),
      ...(row.breaks?.length
        ? [{ layer: "tenant" as const, tenantId, key: CALENDAR_KEYS.breaks, value: row.breaks }]
        : []),
    ];
    // Launch batch G: the delete is off until the owner turns it on
    // (`platform.legacySettings.delete.enabled`). While it is off the row stays, so only keys
    // the academy has not saved yet are copied (a value saved since is kept).
    const read = (req: { tenantId: string; prefix: string }) => settings.tenantValuesInternal(req);
    const drop = await legacySettingsDeleteOn(read, tenantId);
    const rows = drop ? all : await unsavedLegacyRows(read, tenantId, ["calendar."], all);
    if (rows.length)
      await settings.importLegacyOverrides({ rows, actor: "system:scheduling-move" });
    // Its own committed step: the import above is already committed in settings.
    if (drop)
      await withTenant(orm, { tenantID: tenantId }, (em) =>
        em.execute(`DELETE FROM calendar_settings WHERE tenant_id = ?::uuid`, [uuid]),
      );
  }
  moved.add(tenantId);
}

/** The academy's calendar (defaults where nothing is stored). */
export async function readCalendarSettings(tenantId: string): Promise<CalendarSettings> {
  const hit = cache.get(tenantId);
  if (hit && Date.now() - hit.at < FRESH_MS) return hit.value;
  try {
    await moveLegacyCalendar(tenantId);
    const { entries } = await settings.tenantValuesInternal({ tenantId, prefix: "calendar." });
    const v = (key: string) => entries.find((e) => e.key === key)?.value;
    const zone = v(CALENDAR_KEYS.timeZone);
    const season = v(CALENDAR_KEYS.season);
    const breaks = v(CALENDAR_KEYS.breaks);
    const value: CalendarSettings = {
      timeZone: typeof zone === "string" && zone ? zone : DEFAULT_CALENDAR_TIME_ZONE,
      season: season && typeof season === "object" ? (season as SeasonWindow) : null,
      breaks: Array.isArray(breaks) ? (breaks as CalendarBreak[]) : [],
    };
    cache.set(tenantId, { at: Date.now(), value });
    return value;
  } catch (err) {
    if (hit) return hit.value; // the last answer while the Settings Service is unreachable
    throw err;
  }
}

/** Drop this process's cached calendar for the academy (after the caller's own write). */
export function forgetCalendar(tenantId: string): void {
  cache.delete(tenantId);
}
