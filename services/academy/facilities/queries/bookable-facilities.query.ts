import { defineQuery } from "../../../lib/kit/declaration";

export const bookableFacilities = defineQuery({
  key: "bookable_facilities.get",
  doc: "Spaces opted in to app booking, with their prices and rules.",
  endpoint: { method: "GET", path: "/facilities/bookable" },
  permission: "member",
  prepare: { file: "../facility-app", export: "prepareBookable", caller: true },
  input: null,
  output: `{
    enabled: boolean;
    facilities: {
      resourceId: string;
      label: string;
      name: string;
      kind: string;
      branchName: string;
      timeZone: string;
      pricing: PricingWire;
      rules: PublicRulesWire;
    }[];
  }`,
  typeImports: [{ from: "../wire", names: ["PricingWire", "PublicRulesWire"] }],
  handler: { file: "../facility-app", export: "bookableFacilitiesHandler" },
  meta: { risk: "L2", app: null, resource: "facilities", sensitive: false },
});
