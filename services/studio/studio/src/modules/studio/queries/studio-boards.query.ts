import { defineQuery } from "#lib/kit/declaration";

export const studioBoards = defineQuery({
  key: "studio_boards.get",
  doc: "Live boards the caller can read (optionally one team's).",
  endpoint: { method: "GET", path: "/studio/boards" },
  permission: "member",
  prepare: {
    file: "../../boards/actions/boards.action",
    export: "prepareStudioBoards",
    caller: true,
    async: true,
  },
  input: '{ teamId?: Query<"teamId"> }',
  output: "{ boards: StudioBoardSummaryWire[] }",
  typeImports: [{ from: "../functions/wire.function", names: ["StudioBoardSummaryWire"] }],
  handler: { file: "../../boards/actions/boards.action", export: "studioBoardsHandler" },
  meta: { module: "studio", risk: "L0", app: null, sensitive: false },
});
