import { defineAction } from "../../../lib/kit/declaration";

export const verifySmsProviderConfig = defineAction({
  key: "sms_provider.verify",
  doc: `\`POST /notifications/admin/providers/sms/verify\` — a provider call proving the credentials,
then a test SMS to the admin's own number; \`verified\` only when both succeed (7.3). Resumes
a paused channel (7.7).`,
  endpoint: { method: "POST", path: "/notifications/admin/providers/sms/verify" },
  permission: { key: "settings.tenant.edit", scope: null },
  idempotency: { op: "verifySms" },
  audit: { action: "provider_config.verified" },
  prepare: { file: "../sms-api", export: "prepareVerifySmsProviderConfig" },
  input: "SmsVerifyWire",
  output: '{ status: SmsProviderViewWire["status"]; message: string; }',
  typeImports: [{ from: "../sms-api", names: ["SmsVerifyWire", "SmsProviderViewWire"] }],
  handler: { file: "../sms-api", export: "verifySmsProviderConfigHandler" },
  meta: {
    risk: "L3",
    app: null,
    resource: "marketing",
    invalidates: ["marketing"],
    live: false,
    sensitive: false,
  },
});
