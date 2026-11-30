import { defineQuery } from "../../../../../../platform/service-kit/kit/declaration";

export const listMetas = defineQuery({
  key: "metas.list",
  doc: "A read with `meta.app` and `meta.input`: both blocks, no `live`.",
  endpoint: { method: "GET", path: "/metas" },
  permission: { key: "structure.view", scope: null },
  input: "ListMetasRequest",
  output: "{ items: MetaWire[] }",
  typeImports: [{ from: "../../../wire", names: ["ListMetasRequest", "MetaWire"] }],
  handler: { file: "../../../metas", export: "listMetasHandler" },
  meta: {
    risk: "L0",
    app: "payroll",
    input: { file: "../../../inputs", export: "createMetaInput" },
  },
});
