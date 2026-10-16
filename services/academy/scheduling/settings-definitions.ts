import { defineSettings } from "@academorix/settings";

/*
 * The academy's calendar — time zone, current season window and term breaks (the conflict
 * engine's calendar) — as `scheduling.*` keys: spec 049's Definitions File (data and pure
 * validators only). The values live in the Settings Service; `./settings.ts` reads and writes
 * them.
 *
 * Every key is `operatorOnly`: the one editor is scheduling's own `PUT /schedule/calendar`
 * (`events.manage`, validating the zone, the season and every break together, with its own
 * audit), which writes through the settings service's system move; the generic
 * `PUT /settings/values` stays closed to academy members.
 */

export const SCHEDULING_DEFAULT_TIME_ZONE = "Asia/Dubai";

const OWNED = {
  scopes: ["tenant"],
  operatorOnly: true,
  permission: { tenant: "settings.tenant.edit" },
  sensitivity: "public",
  page: "scheduling",
  group: "calendar",
  surfaces: ["console"],
} as const;

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isDay = (v: unknown) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

export default defineSettings("scheduling", {
  "scheduling.timeZone": {
    type: "string",
    default: SCHEDULING_DEFAULT_TIME_ZONE,
    ...OWNED,
    i18n: { label: "setting.scheduling.timeZone" },
    order: 1,
    validate: (v) => {
      try {
        const zone = new Intl.DateTimeFormat("en", { timeZone: String(v) }).resolvedOptions();
        return zone.timeZone ? null : "must be an IANA time zone";
      } catch {
        return "must be an IANA time zone";
      }
    },
  },
  "scheduling.season": {
    type: "json",
    default: null, // no season window (a reset leaves this)
    ...OWNED,
    i18n: { label: "setting.scheduling.season" },
    order: 2,
    validate: (v) =>
      v === null ||
      (isObj(v) &&
        typeof v.name === "string" &&
        isDay(v.startsOn) &&
        isDay(v.endsOn) &&
        (v.startsOn as string) <= (v.endsOn as string))
        ? null
        : "needs a name and a start and end day (the end not before the start)",
  },
  "scheduling.breaks": {
    type: "json",
    default: [],
    ...OWNED,
    i18n: { label: "setting.scheduling.breaks" },
    order: 3,
    validate: (v) =>
      Array.isArray(v) &&
      v.every((b) => isObj(b) && typeof b.name === "string" && isDay(b.startsOn) && isDay(b.endsOn))
        ? null
        : "must be a list of breaks with a name, start day and end day",
  },
});
