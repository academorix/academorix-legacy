import { defineQuery } from "../../../lib/kit/declaration";

export const facilities = defineQuery({
  key: "facilities.get",
  doc: "Every space with inherited hours / pricing, blocks and upcoming bookings. `facilities.view`.",
  endpoint: { method: "GET", path: "/facilities" },
  permission: { key: "facilities.view", scope: null },
  input: `{
    branchScopeId?: Query<"branchScopeId">;
  }`,
  output: `{
    facilities: FacilityViewWire[];
    settings: { publicBookingEnabled: boolean; currency: string };
    branches: {
      scopeId: string;
      name: string;
      currency: string;
      timeZone: string;
      location: { lat: number; lng: number } | null;
    }[];
    can: { manage: boolean; book: boolean };
  }`,
  typeImports: [{ from: "../wire", names: ["FacilityViewWire"] }],
  handler: { file: "../facility-console", export: "facilitiesHandler" },
  meta: { risk: "L0", app: null, sensitive: false },
});
