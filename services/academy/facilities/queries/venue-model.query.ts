import { defineQuery } from "../../../lib/kit/declaration";

export const venueModel = defineQuery({
  key: "venue_model.get",
  doc: null,
  endpoint: { method: "GET", path: "/facilities/venues/:venueId/model" },
  permission: "member",
  prepare: { file: "../venue-reads", export: "prepareVenueModel", caller: true, async: true },
  input: "{ venueId: string; draft?: Query<boolean> }",
  output: "VenueModelWire",
  typeImports: [{ from: "../venues", names: ["VenueModelWire"] }],
  handler: { file: "../venue-reads", export: "venueModelHandler" },
  meta: { risk: "L2", app: null, sensitive: false },
});
