import { defineAction } from "../../../../../../platform/service-kit/kit/declaration";

export const inputMeta = defineAction({
  key: "input_meta.run",
  doc: "A write with `meta.input` only: the request check after the permission check.",
  endpoint: { method: "POST", path: "/metas/input" },
  permission: { key: "structure.edit", scope: null },
  idempotency: { op: "inputMeta" },
  audit: { action: "meta.input" },
  input: "MetaDraft",
  output: "MetaWire",
  typeImports: [{ from: "../../../wire", names: ["MetaDraft", "MetaWire"] }],
  handler: { file: "../../../metas", export: "inputMetaHandler" },
  meta: { risk: "L2", input: { file: "../../../inputs", export: "createMetaInput" } },
});
