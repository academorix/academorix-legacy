import { defineAction } from "../../../../../../platform/service-kit/kit/declaration";

export const appMeta = defineAction({
  key: "app_meta.run",
  doc: "A write with `meta.app` only: the app gate after the permission check.",
  endpoint: { method: "POST", path: "/metas/app" },
  permission: { key: "structure.edit", scope: null },
  idempotency: { op: "appMeta" },
  audit: { action: "meta.app" },
  input: "MetaDraft",
  output: "MetaWire",
  typeImports: [{ from: "../../../wire", names: ["MetaDraft", "MetaWire"] }],
  handler: { file: "../../../metas", export: "appMetaHandler" },
  meta: { risk: "L2", app: "payroll" },
});
