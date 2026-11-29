import { defineQuery } from "../../../../../../lib/kit/declaration";

export const competition = defineQuery({
  key: "competition.get",
  doc: null,
  endpoint: { method: "GET", path: "/competition/competitions/:id" },
  permission: "member",
  input: "{ id: string }",
  output: "CompetitionDetailWire",
  typeImports: [{ from: "./wire", names: ["CompetitionDetailWire"] }],
  handler: { file: "../actions/endpoints", export: "competitionHandler" },
  meta: { risk: "L0", app: null, module: "competition", sensitive: false },
});
