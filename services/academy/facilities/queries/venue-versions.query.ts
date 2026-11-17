import { defineQuery } from "../../../lib/kit/declaration";

export const venueVersions = defineQuery({
  key: "venue_versions.get",
  doc: null,
  endpoint: { method: "GET", path: "/facilities/venues/:venueId/versions" },
  permission: "member",
  prepare: { file: "../venue-reads", export: "prepareVenueVersions", caller: true, async: true },
  input: "{ venueId: string }",
  output: "{ items: VenueVersionWire[] }",
  typeImports: [{ from: "../venues", names: ["VenueVersionWire"] }],
  handler: { file: "../venue-reads", export: "venueVersionsHandler" },
  meta: { risk: "L2", app: null, sensitive: false },
});
