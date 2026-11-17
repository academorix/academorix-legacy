import { defineQuery } from "../../../lib/kit/declaration";

export const templateCopy = defineQuery({
  key: "template_copy.get",
  doc: "`GET /notifications/admin/templates/:key/:locale`",
  endpoint: { method: "GET", path: "/notifications/admin/templates/:key/:locale" },
  permission: { key: "console.access", scope: null },
  prepare: { file: "../copy-api", export: "prepareTemplateCopy" },
  input: "{ key: string; locale: string; }",
  output: "TemplateCopyWire",
  typeImports: [{ from: "../copy-api", names: ["TemplateCopyWire"] }],
  handler: { file: "../copy-api", export: "templateCopyHandler" },
  meta: { risk: "L0", app: null, sensitive: false },
});
