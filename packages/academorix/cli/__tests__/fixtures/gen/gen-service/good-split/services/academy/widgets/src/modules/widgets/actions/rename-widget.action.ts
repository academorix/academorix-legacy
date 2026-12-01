import { defineAction } from "../../../../../../platform/service-kit/kit/declaration";

export const renameWidget = defineAction({
  key: "rename_widget.run",
  doc: `\`PATCH /widgets/:id\` — rename a widget. A rename that changes nothing writes no audit
line.`,
  endpoint: { method: "PATCH", path: "/widgets/:id" },
  permission: { key: "structure.edit", scope: null },
  idempotency: { op: "renameWidget" },
  audit: { action: "widget.renamed" },
  input: "Idem & { id: string; name: string }",
  output: "WidgetWire",
  typeImports: [{ from: "../../../wire", names: ["WidgetWire"] }],
  handler: { file: "../../../widgets", export: "renameWidgetHandler" },
});
