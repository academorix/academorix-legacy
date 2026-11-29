import { defineQuery } from "../../../../../../lib/kit/declaration";

export const myFacilityBookings = defineQuery({
  key: "my_facility_bookings.get",
  doc: "The caller's own hires, newest first.",
  endpoint: { method: "GET", path: "/facilities/my-bookings" },
  permission: "member",
  input: null,
  output: "{ items: BookingViewWire[] }",
  typeImports: [{ from: "../actions/endpoints", names: ["BookingViewWire"] }],
  handler: { file: "../actions/endpoints", export: "myFacilityBookingsHandler" },
  meta: { risk: "L0", app: null, sensitive: false },
});
