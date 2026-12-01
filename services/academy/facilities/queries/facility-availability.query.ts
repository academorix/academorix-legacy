import { defineQuery } from "../../../lib/kit/declaration";

export const facilityAvailability = defineQuery({
  key: "facility_availability.get",
  doc: "Free start times on a date for `minutes`, each with its quote.",
  endpoint: { method: "GET", path: "/facilities/availability" },
  permission: "member",
  prepare: { file: "../endpoints", export: "prepareFacilityAvailability", caller: true },
  input: `{
    resourceId: Query<"resourceId">;
    date: Query<"date">;
    minutes: Query<number, "minutes">;
  }`,
  output: `{
    slots: { start: string; end: string; quote: QuoteWire }[];
  }`,
  typeImports: [{ from: "../endpoints", names: ["QuoteWire"] }],
  handler: { file: "../endpoints", export: "facilityAvailabilityHandler" },
  meta: { risk: "L0", app: null, sensitive: false, module: "facilities" },
});
