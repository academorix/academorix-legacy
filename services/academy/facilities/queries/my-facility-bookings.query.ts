import { defineQuery } from "../../../lib/kit/declaration";

export const myFacilityBookings = defineQuery({
  key: "my_facility_bookings.get",
  doc: "The caller's own hires, newest first.",
  endpoint: { method: "GET", path: "/facilities/my-bookings" },
  permission: "member",
  input: null,
  output: "{ items: BookingViewWire[] }",
  typeImports: [{ from: "../wire", names: ["BookingViewWire"] }],
  handler: { file: "../facility-app", export: "myFacilityBookingsHandler" },
  meta: { risk: "L0", app: null, resource: "facilities", sensitive: false },
});
