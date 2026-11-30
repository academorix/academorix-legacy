import { defineAction } from "../../../../../../platform/service-kit/kit/declaration";

export const plainMeta = defineAction({
  key: "plain_meta.run",
  doc: "A write with no `meta`: the wrapper is the one every service has.",
  endpoint: { method: "POST", path: "/metas/plain" },
  permission: { key: "structure.edit", scope: null },
  idempotency: { op: "plainMeta" },
  audit: { action: "meta.plain" },
  input: "MetaDraft",
  output: "MetaWire",
  typeImports: [{ from: "../../../wire", names: ["MetaDraft", "MetaWire"] }],
  handler: { file: "../../../metas", export: "plainMetaHandler" },
});
