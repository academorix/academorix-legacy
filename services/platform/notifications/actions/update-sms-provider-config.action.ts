import { defineAction } from "../../../lib/kit/declaration";

export const updateSmsProviderConfig = defineAction({
  key: "sms_provider.update",
  doc: "`PUT /notifications/admin/providers/sms` — choose provider, account model and sender.",
  endpoint: { method: "PUT", path: "/notifications/admin/providers/sms" },
  permission: { key: "settings.tenant.edit", scope: null },
  idempotency: { op: "updateSmsProvider" },
  audit: { action: "provider_config.changed" },
  prepare: { file: "../sms-api", export: "prepareUpdateSmsProviderConfig" },
  input: "SmsProviderInputWire",
  output: "SmsProviderViewWire",
  typeImports: [{ from: "../sms-api", names: ["SmsProviderInputWire", "SmsProviderViewWire"] }],
  handler: { file: "../sms-api", export: "updateSmsProviderConfigHandler" },
  meta: {
    risk: "L3",
    app: null,
    resource: "marketing",
    invalidates: ["marketing"],
    live: false,
    sensitive: false,
  },
});
