import { defineQuery } from "../../../lib/kit/declaration";

export const facilityAvailability = defineQuery({
  key: "facility_availability.get",
  doc: "Free start times on a date for `minutes`, each with its quote.",
  endpoint: { method: "GET", path: "/facilities/availability" },
  permission: "member",
  prepare: { file: "../facility-app", export: "prepareFacilityAvailability", caller: true },
  input: `{
    resourceId: Query<"resourceId">;
    date: Query<"date">;
    minutes: Query<number, "minutes">;
  }`,
  output: `{
    slots: { start: string; end: string; quote: QuoteWire }[];
  }`,
  typeImports: [{ from: "../wire", names: ["QuoteWire"] }],
  handler: { file: "../facility-app", export: "facilityAvailabilityHandler" },
  meta: { risk: "L2", app: null, sensitive: false },
});
