import { defineAction } from "../../../lib/kit/declaration";

export const setFacilitySettings = defineAction({
  key: "set_facility_settings.run",
  doc: "The academy switch for app booking and the billing currency. `facilities.manage`.",
  endpoint: { method: "PUT", path: "/facilities/settings" },
  permission: { key: "facilities.manage", scope: null },
  idempotency: { op: "setFacilitySettings" },
  audit: { action: "facility.updated" },
  prepare: { file: "../facility-console", export: "prepareSetFacilitySettings" },
  input: `{
    idempotencyKey: Header<"Idempotency-Key">;
    publicBookingEnabled: boolean;
    currency?: string;
  }`,
  output: "{ publicBookingEnabled: boolean; currency: string }",
  typeImports: [],
  handler: { file: "../facility-console", export: "setFacilitySettingsHandler" },
  meta: {
    risk: "L2",
    app: null,
    resource: "facilities",
    invalidates: ["facilities"],
    live: false,
    sensitive: false,
  },
});
