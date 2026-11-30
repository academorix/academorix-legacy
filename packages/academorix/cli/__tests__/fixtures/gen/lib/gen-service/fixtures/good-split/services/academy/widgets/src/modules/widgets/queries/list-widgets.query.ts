import { defineQuery } from "../../../../../../platform/service-kit/kit/declaration";

export const listWidgets = defineQuery({
  key: "widgets.list",
  doc: "List the academy's widgets.",
  endpoint: { method: "GET", path: "/widgets" },
  permission: "member",
  input: `{
    includeArchived?: Query<boolean>;
  }`,
  output: "{ items: WidgetWire[] }",
  typeImports: [{ from: "../../../wire", names: ["WidgetWire"] }],
  handler: { file: "../../../widgets", export: "listWidgetsHandler" },
});
