import { defineQuery } from "../../../lib/kit/declaration";

export const venues = defineQuery({
  key: "venues.get",
  doc: null,
  endpoint: { method: "GET", path: "/facilities/venues" },
  permission: "member",
  prepare: { file: "../venue-reads", export: "prepareVenues", caller: true, async: true },
  input: null,
  output: "{ venues: VenueSummaryWire[] }",
  typeImports: [{ from: "../venues", names: ["VenueSummaryWire"] }],
  handler: { file: "../venue-reads", export: "venuesHandler" },
  meta: { risk: "L0", app: null, resource: "facilities", sensitive: false },
});
