import { defineQuery } from "../../../lib/kit/declaration";

export const myCalendars = defineQuery({
  key: "my_calendars.get",
  doc: "The caller's calendar connections in the active tenant.",
  endpoint: { method: "GET", path: "/calendar-sync/connections" },
  permission: "member",
  input: null,
  output: "{ connections: CalendarConnectionWire[] }",
  typeImports: [{ from: "../wire", names: ["CalendarConnectionWire"] }],
  handler: { file: "../connections", export: "myCalendarsHandler" },
  meta: { risk: "L0", app: null, sensitive: false },
});
