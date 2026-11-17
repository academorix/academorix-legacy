import { defineQuery } from "../../../lib/kit/declaration";

export const messagingUsage = defineQuery({
  key: "messaging_usage.get",
  doc: "`GET /notifications/admin/providers/usage` — this month's managed sends against the limits (BYO is unlimited).",
  endpoint: { method: "GET", path: "/notifications/admin/providers/usage" },
  permission: { key: "marketing.view", scope: null, or: ["settings.tenant.edit"] },
  prepare: { file: "../sms-api", export: "prepareMessagingUsage", caller: true, async: true },
  input: null,
  output: "{ items: ManagedUsage[]; }",
  typeImports: [{ from: "../quota", names: ["ManagedUsage"] }],
  handler: { file: "../sms-api", export: "messagingUsageHandler" },
  meta: { risk: "L3", app: null, sensitive: false },
});
