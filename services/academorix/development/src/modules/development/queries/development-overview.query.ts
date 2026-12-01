import { defineQuery } from "#lib/kit/declaration";

export const developmentOverview = defineQuery({
  key: "development_overview.get",
  doc: `Development › Overview (plan §27): skills per category across the athletes on teams the
caller covers, how many were assessed lately, and the latest assessments. Staff only; notes
never leave here.`,
  endpoint: { method: "GET", path: "/development/overview" },
  permission: "member",
  prepare: {
    file: "../actions/api-cards.action",
    export: "prepareDevelopmentOverview",
    caller: true,
  },
  input: null,
  output: "DevelopmentOverviewWire",
  typeImports: [{ from: "../functions/wire.function", names: ["DevelopmentOverviewWire"] }],
  handler: { file: "../actions/api-cards.action", export: "developmentOverviewHandler" },
  meta: { risk: "L0", app: null, sensitive: false },
});
