import { defineAction } from "../../../lib/kit/declaration";

export const setCalendarSyncPrefs = defineAction({
  key: "set_calendar_sync_prefs.run",
  doc: "Change the overlay preference and / or one own connection's switches; answers the new state.",
  endpoint: { method: "PUT", path: "/calendar-sync/preferences" },
  permission: "member",
  idempotency: { op: "setCalendarSyncPrefs" },
  audit: { action: "calendar_connection.updated" },
  prepare: { file: "../state", export: "prepareSetCalendarSyncPrefs" },
  before: { file: "../state", export: "saveOverlayPref" },
  afterCommit: { file: "../state", export: "publishPrefsBusy" },
  finish: { file: "../state", export: "finishSetCalendarSyncPrefs", caller: true },
  input: "PrefsRequest",
  output: "CalendarSyncStateWire",
  typeImports: [{ from: "../wire", names: ["PrefsRequest", "CalendarSyncStateWire"] }],
  handler: { file: "../state", export: "setCalendarSyncPrefsHandler" },
  meta: {
    risk: "L1",
    app: null,
    resource: "schedule",
    invalidates: ["schedule"],
    live: false,
    sensitive: false,
  },
});
