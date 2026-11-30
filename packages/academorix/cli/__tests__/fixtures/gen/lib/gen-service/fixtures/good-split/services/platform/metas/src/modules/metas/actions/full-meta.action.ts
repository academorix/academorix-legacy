import { defineAction } from "../../../../../../platform/service-kit/kit/declaration";

export const fullMeta = defineAction({
  key: "full_meta.run",
  doc: "A write with all three, a scope, a prepare, an afterCommit and a finish: the whole order.",
  endpoint: { method: "PUT", path: "/metas/:id" },
  permission: {
    key: "structure.edit",
    scope: { from: { file: "../../../metas", export: "metaRoot" } },
  },
  idempotency: { op: "fullMeta:{req.id}" },
  audit: { action: "meta.full" },
  prepare: { file: "../../../metas", export: "prepareFullMeta" },
  afterCommit: { file: "../../../metas", export: "afterFullMeta" },
  finish: { file: "../../../metas", export: "finishFullMeta" },
  input: "Idem & { id: string; name: string }",
  output: "MetaWire",
  typeImports: [{ from: "../../../wire", names: ["MetaWire"] }],
  handler: { file: "../../../metas", export: "fullMetaHandler" },
  meta: {
    risk: "L3",
    actors: ["user"],
    app: "payroll",
    input: { file: "../../../inputs", export: "renameMetaInput" },
    resource: "meta",
    invalidates: ["meta"],
    live: true,
    sensitive: false,
  },
});
