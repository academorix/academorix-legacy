import { defineQuery } from "../../../lib/kit/declaration";

export const smsProviderConfig = defineQuery({
  key: "sms_provider.get",
  doc: "`GET /notifications/admin/providers/sms` — the academy's SMS provider (no credential value).",
  endpoint: { method: "GET", path: "/notifications/admin/providers/sms" },
  permission: { key: "marketing.view", scope: null, or: ["settings.tenant.edit"] },
  input: null,
  output: "SmsProviderViewWire",
  typeImports: [{ from: "../sms-api", names: ["SmsProviderViewWire"] }],
  handler: { file: "../sms-api", export: "smsProviderConfigHandler" },
  meta: { risk: "L3", app: null, sensitive: false },
});
