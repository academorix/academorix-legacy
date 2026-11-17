import { defineAction } from "../../../lib/kit/declaration";

export const issueRecordQr = defineAction({
  key: "record_qr.issue",
  doc: null,
  endpoint: { method: "POST", path: "/records/qr-tokens" },
  permission: { key: "console.workspace", scope: null },
  idempotency: { op: "issueRecordQr" },
  audit: { action: "record_qr.issued" },
  prepare: { file: "../record-handlers", export: "prepareIssueRecordQr" },
  input: `{
    idempotencyKey: Header<"Idempotency-Key">;
    publicId: string;
  }`,
  output: "RecordQrWire",
  typeImports: [{ from: "../wire", names: ["RecordQrWire"] }],
  handler: { file: "../record-handlers", export: "issueRecordQrHandler" },
  meta: { risk: "L1", app: null, live: false, sensitive: false },
});
