import { defineQuery } from "#lib/kit/declaration";

export const teamTestBoard = defineQuery({
  key: "team_test_board.get",
  doc: "Latest result per battery test per athlete, with band, percentile and trend.",
  endpoint: { method: "GET", path: "/development/teams/:teamId/test-board" },
  permission: "member",
  input: "{ teamId: string }",
  output: "TeamTestBoardWire",
  typeImports: [{ from: "../functions/wire.function", names: ["TeamTestBoardWire"] }],
  handler: { file: "../actions/api-tests.action", export: "teamTestBoardHandler" },
  meta: { risk: "L0", app: null, module: "performance", sensitive: false },
});
