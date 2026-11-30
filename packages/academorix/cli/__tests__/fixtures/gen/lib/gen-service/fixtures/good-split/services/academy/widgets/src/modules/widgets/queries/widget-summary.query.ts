import { defineQuery } from "../../../../../../platform/service-kit/kit/declaration";

export const widgetSummary = defineQuery({
  key: "widget_summary.get",
  doc: "The totals shown on the widgets page.",
  endpoint: { method: "GET", path: "/widgets/summary" },
  permission: { key: "structure.view", scope: null },
  input: null,
  output: "{ total: number }",
  typeImports: [],
  handler: { file: "../../../widgets", export: "widgetSummaryHandler" },
});
