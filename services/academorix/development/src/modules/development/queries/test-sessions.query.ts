import { defineQuery } from "#lib/kit/declaration";

export const testSessions = defineQuery({
  key: "test_sessions.get",
  doc: "Test sessions of the teams the caller may read, newest first.",
  endpoint: { method: "GET", path: "/development/test-sessions" },
  permission: "member",
  input: '{ teamId?: Query<"teamId"> }',
  output: "{ sessions: TestSessionRowWire[] }",
  typeImports: [{ from: "../functions/wire.function", names: ["TestSessionRowWire"] }],
  handler: { file: "../actions/api-tests.action", export: "testSessionsHandler" },
  meta: { risk: "L0", app: null, module: "performance", sensitive: false },
});
