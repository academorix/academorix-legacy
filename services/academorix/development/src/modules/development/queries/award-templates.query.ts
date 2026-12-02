import { defineQuery } from "#lib/kit/declaration";

export const awardTemplates = defineQuery({
  key: "award_templates.get",
  doc: null,
  endpoint: { method: "GET", path: "/development/award-templates" },
  permission: "member",
  prepare: { file: "../actions/api-awards.action", export: "prepareAwardTemplates", caller: true },
  input: null,
  output: "{ templates: AwardTemplateViewWire[] }",
  typeImports: [{ from: "../functions/wire.function", names: ["AwardTemplateViewWire"] }],
  handler: { file: "../actions/api-awards.action", export: "awardTemplatesHandler" },
  meta: { risk: "L0", app: null, module: "awards", sensitive: false },
});
