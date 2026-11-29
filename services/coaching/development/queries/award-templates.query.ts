import { defineQuery } from "../../../lib/kit/declaration";

export const awardTemplates = defineQuery({
  key: "award_templates.get",
  doc: null,
  endpoint: { method: "GET", path: "/development/award-templates" },
  permission: "member",
  prepare: { file: "../api-awards", export: "prepareAwardTemplates", caller: true },
  input: null,
  output: "{ templates: AwardTemplateViewWire[] }",
  typeImports: [{ from: "../wire", names: ["AwardTemplateViewWire"] }],
  handler: { file: "../api-awards", export: "awardTemplatesHandler" },
  meta: { risk: "L0", app: null, module: "awards", sensitive: false },
});
