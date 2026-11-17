import { defineQuery } from "../../../lib/kit/declaration";

export const resolveRecordRef = defineQuery({
  key: "record_ref.resolve",
  doc: null,
  endpoint: { method: "GET", path: "/records/refs/:displayId" },
  permission: { key: "console.access", scope: null },
  prepare: { file: "../record-handlers", export: "prepareResolveRecordRef" },
  input: "{ displayId: string }",
  output: "RecordRefWire",
  typeImports: [{ from: "../wire", names: ["RecordRefWire"] }],
  handler: { file: "../record-handlers", export: "resolveRecordRefHandler" },
  meta: { risk: "L0", app: null, sensitive: false },
});
