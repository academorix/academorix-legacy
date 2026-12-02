import { defineAction } from "../../../../../../platform/service-kit/kit/declaration";

export const createWidget = defineAction({
  key: "widget.create",
  doc: "`POST /widgets` — add a widget.",
  endpoint: { method: "POST", path: "/widgets" },
  permission: { key: "structure.edit", scope: null },
  idempotency: { op: "createWidget" },
  audit: { action: "widget.created" },
  prepare: { file: "../../../widgets", export: "prepareCreateWidget" },
  input: "Idem & WidgetDraftWire",
  output: "WidgetWire",
  typeImports: [{ from: "../../../wire", names: ["WidgetDraftWire", "WidgetWire"] }],
  handler: { file: "../../../widgets", export: "createWidgetHandler" },
});
