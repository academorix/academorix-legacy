import { defineQuery } from "#lib/kit/declaration";

export const pathwayBoard = defineQuery({
  key: "pathway_board.get",
  doc: null,
  endpoint: { method: "GET", path: "/development/pathways/:id/board" },
  permission: "member",
  prepare: { file: "../actions/api-pathways.action", export: "preparePathwayBoard", caller: true },
  input: "{ id: string }",
  output: "PathwayBoardWire",
  typeImports: [{ from: "../functions/wire.function", names: ["PathwayBoardWire"] }],
  handler: { file: "../actions/api-pathways.action", export: "pathwayBoardHandler" },
  meta: { risk: "L0", app: null, module: "pathways", sensitive: false },
});
