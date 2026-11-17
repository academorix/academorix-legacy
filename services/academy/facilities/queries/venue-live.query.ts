import { defineQuery } from "../../../lib/kit/declaration";

export const venueLive = defineQuery({
  key: "venue_live.get",
  doc: null,
  endpoint: { method: "GET", path: "/facilities/venues/:venueId/live" },
  permission: "member",
  prepare: { file: "../venue-live", export: "prepareVenueLive", caller: true, async: true },
  input: "{ venueId: string; at?: Query<string> }",
  output: "VenueLiveWire",
  typeImports: [{ from: "../venue-live", names: ["VenueLiveWire"] }],
  handler: { file: "../venue-live", export: "venueLiveHandler" },
  meta: { risk: "L0", app: null, sensitive: false },
});
