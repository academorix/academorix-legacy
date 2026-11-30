import { defineAction } from "../../../../../../platform/service-kit/kit/declaration";

export const liveMeta = defineAction({
  key: "live_meta.run",
  doc: "A write with `meta.live` only: one record-changed notice per entry, after the audit line.",
  endpoint: { method: "POST", path: "/metas/live" },
  permission: { key: "structure.edit", scope: null },
  idempotency: { op: "liveMeta" },
  audit: { action: "meta.live" },
  input: "MetaDraft",
  output: "MetaWire",
  typeImports: [{ from: "../../../wire", names: ["MetaDraft", "MetaWire"] }],
  handler: { file: "../../../metas", export: "liveMetaHandler" },
  meta: { risk: "L1", resource: "meta", live: true },
});
