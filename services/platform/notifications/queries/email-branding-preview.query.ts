import { defineQuery } from "../../../lib/kit/declaration";

export const emailBrandingPreview = defineQuery({
  key: "email_branding_preview.get",
  doc: "`GET /notifications/admin/email-branding/preview` — one sample email in the academy's frame.",
  endpoint: { method: "GET", path: "/notifications/admin/email-branding/preview" },
  permission: { key: "console.access", scope: null },
  prepare: { file: "../email-branding", export: "prepareEmailBrandingPreview" },
  db: false,
  input: "{ template: Query<string>; locale?: Query<string>; }",
  output: "EmailBrandingPreviewWire",
  typeImports: [{ from: "../email-branding", names: ["EmailBrandingPreviewWire"] }],
  handler: { file: "../email-branding", export: "emailBrandingPreviewHandler" },
  meta: { risk: "L0", app: null, sensitive: false },
});
