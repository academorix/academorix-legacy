import { defineQuery } from "#lib/kit/declaration";

export const facilityUtilisation = defineQuery({
  key: "facility_utilisation.get",
  doc: "Utilisation with hire revenue over up to 3 months. `facilities.view`.",
  endpoint: { method: "GET", path: "/facilities/utilisation" },
  permission: { key: "facilities.view", scope: null },
  prepare: { file: "../actions/endpoints.action", export: "prepareFacilityUtilisation" },
  input: `{
    from: Query<"from">;
    to: Query<"to">;
    branchScopeId?: Query<"branchScopeId">;
  }`,
  output: `{
    from: string;
    to: string;
    totals: {
      availableMinutes: number;
      usedMinutes: number;
      utilisation: number;
      hireRevenueMinor: number;
      hireCount: number;
    };
    rows: {
      resourceId: string;
      name: string;
      availableMinutes: number;
      usedMinutes: number;
      utilisation: number;
      hireRevenueMinor: number;
      hireCount: number;
    }[];
  }`,
  typeImports: [],
  handler: { file: "../actions/endpoints.action", export: "facilityUtilisationHandler" },
  meta: { risk: "L0", app: null, sensitive: false, module: "facilities", public: true },
});
