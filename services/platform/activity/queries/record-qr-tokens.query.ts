import { defineQuery } from "../../../lib/kit/declaration";

export const recordQrTokens = defineQuery({
  key: "qr_tokens.record",
  doc: null,
  endpoint: { method: "GET", path: "/records/qr-tokens" },
  permission: { key: "console.workspace", scope: null },
  prepare: { file: "../record-handlers", export: "prepareRecordQrTokens" },
  input: '{ publicId: Query<string, "publicId"> }',
  output: "{ tokens: RecordQrWire[] }",
  typeImports: [{ from: "../wire", names: ["RecordQrWire"] }],
  handler: { file: "../record-handlers", export: "recordQrTokensHandler" },
  meta: { risk: "L1", app: null, sensitive: false },
});
