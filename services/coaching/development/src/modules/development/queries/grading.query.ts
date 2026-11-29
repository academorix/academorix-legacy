import { defineQuery } from "#lib/kit/declaration";

export const grading = defineQuery({
  key: "grading.get",
  doc: null,
  endpoint: { method: "GET", path: "/development/gradings/:id" },
  permission: "member",
  input: "{ id: string }",
  output: "GradingSessionDetailWire",
  typeImports: [{ from: "../functions/wire", names: ["GradingSessionDetailWire"] }],
  handler: { file: "../actions/api-gradings", export: "gradingHandler" },
  meta: { risk: "L0", app: null, sensitive: false },
});
