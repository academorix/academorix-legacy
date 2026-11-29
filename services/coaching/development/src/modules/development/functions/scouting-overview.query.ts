import { defineQuery } from "../../../../../../lib/kit/declaration";

export const scoutingOverview = defineQuery({
  key: "scouting_overview.get",
  doc: null,
  endpoint: { method: "GET", path: "/development/scouting" },
  permission: "member",
  input: null,
  output: "ScoutingOverviewWire",
  typeImports: [{ from: "./wire", names: ["ScoutingOverviewWire"] }],
  handler: { file: "../actions/api-scouting", export: "scoutingOverviewHandler" },
  meta: { risk: "L0", app: null, module: "pathways", sensitive: false },
});
