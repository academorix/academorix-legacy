import { defineAction } from "../../../lib/kit/declaration";

export const calendarSettings = defineAction({
  key: "calendar_settings.run",
  doc: "Switch pushing sessions / reading free-busy for the caller's calendar.",
  endpoint: { method: "POST", path: "/calendar-sync/settings" },
  permission: "member",
  idempotency: { op: "calendarSettings:{req.provider}" },
  audit: null,
  prepare: { file: "../connections", export: "prepareCalendarSettings" },
  finish: { file: "../connections", export: "finishCalendarSettings", caller: true, request: true },
  input: "SettingsRequest",
  output: "CalendarConnectionWire",
  typeImports: [{ from: "../wire", names: ["SettingsRequest", "CalendarConnectionWire"] }],
  handler: { file: "../connections", export: "calendarSettingsHandler" },
  meta: { risk: "L1", app: null, live: false, sensitive: false },
});
