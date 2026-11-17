import { defineAction } from "../../../lib/kit/declaration";

export const revokeRecordQr = defineAction({
  key: "record_qr.revoke",
  doc: null,
  endpoint: { method: "PUT", path: "/records/qr-tokens/:id/revoke" },
  permission: { key: "console.workspace", scope: null },
  idempotency: { op: "revokeRecordQr" },
  audit: { action: "record_qr.revoked" },
  prepare: { file: "../record-handlers", export: "prepareRevokeRecordQr" },
  input: '{ id: string; idempotencyKey: Header<"Idempotency-Key"> }',
  output: "RecordQrWire",
  typeImports: [{ from: "../wire", names: ["RecordQrWire"] }],
  handler: { file: "../record-handlers", export: "revokeRecordQrHandler" },
  meta: { risk: "L1", app: null, live: false, sensitive: false },
});
