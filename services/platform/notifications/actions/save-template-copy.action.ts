import { defineAction } from "../../../lib/kit/declaration";

export const saveTemplateCopy = defineAction({
  key: "template_copy.save",
  doc: "`PUT /notifications/admin/templates/:key/:locale` — save a draft, publish, or remove.",
  endpoint: { method: "PUT", path: "/notifications/admin/templates/:key/:locale" },
  permission: { key: "notifications.settings.edit", scope: null },
  idempotency: { op: "saveTemplateCopy" },
  audit: { action: "settings.updated" },
  prepare: { file: "../copy-api", export: "prepareSaveTemplateCopy" },
  input: "SaveTemplateCopyRequest",
  output: "TemplateCopyWire",
  typeImports: [{ from: "../copy-api", names: ["SaveTemplateCopyRequest", "TemplateCopyWire"] }],
  handler: { file: "../copy-api", export: "saveTemplateCopyHandler" },
  meta: {
    risk: "L2",
    app: null,
    resource: "notificationsAdmin",
    invalidates: ["notificationsAdmin"],
    live: false,
    sensitive: false,
  },
});
