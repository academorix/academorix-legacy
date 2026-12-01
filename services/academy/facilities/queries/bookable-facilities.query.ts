import { defineQuery } from "../../../lib/kit/declaration";

export const bookableFacilities = defineQuery({
  key: "bookable_facilities.get",
  doc: "Spaces opted in to app booking, with their prices and rules.",
  endpoint: { method: "GET", path: "/facilities/bookable" },
  permission: "member",
  prepare: { file: "../endpoints", export: "prepareBookableFacilities", caller: true },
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
  typeImports: [{ from: "../endpoints", names: ["PricingWire", "PublicRulesWire"] }],
  handler: { file: "../endpoints", export: "bookableFacilitiesHandler" },
  meta: { risk: "L0", app: null, sensitive: false, module: "facilities" },
});
