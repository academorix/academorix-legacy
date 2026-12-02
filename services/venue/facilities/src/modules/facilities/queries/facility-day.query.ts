import { defineQuery } from "#lib/kit/declaration";

export const facilityDay = defineQuery({
  key: "facility_day.get",
  doc: "The day board: open hours and everything on each space. `facilities.view`.",
  endpoint: { method: "GET", path: "/facilities/day" },
  permission: { key: "facilities.view", scope: null },
  prepare: { file: "../actions/endpoints.action", export: "prepareFacilityDay" },
  input: `{
    date: Query<"date">;
    branchScopeId?: Query<"branchScopeId">;
  }`,
  output: `{
    date: string;
    timeZone: string;
    rows: {
      facility: { resourceId: string; label: string; depth: number; kind: string };
      open: { start: string; end: string }[];
      items: {
        id: string;
        kind: string;
        title: string;
        start: string;
        end: string;
        resourceId: string;
        status?: string;
      }[];
    }[];
  }`,
  typeImports: [],
  handler: { file: "../actions/endpoints.action", export: "facilityDayHandler" },
  meta: { risk: "L0", app: null, sensitive: false, module: "facilities", public: true },
});
