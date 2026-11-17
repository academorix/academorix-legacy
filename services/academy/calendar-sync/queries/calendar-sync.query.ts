import { defineQuery } from "../../../lib/kit/declaration";

export const calendarSync = defineQuery({
  key: "calendar_sync.get",
  doc: "The caller's calendar state: connections, whether they may connect, the overlay switch.",
  endpoint: { method: "GET", path: "/calendar-sync" },
  permission: "member",
  prepare: { file: "../state", export: "prepareCalendarSync", caller: true, async: true },
  input: null,
  output: "CalendarSyncStateWire",
  typeImports: [{ from: "../wire", names: ["CalendarSyncStateWire"] }],
  handler: { file: "../state", export: "calendarSyncHandler" },
  meta: { risk: "L1", app: null, resource: "schedule", sensitive: false },
});
