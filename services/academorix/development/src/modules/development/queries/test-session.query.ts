import { defineQuery } from "#lib/kit/declaration";

export const testSession = defineQuery({
  key: "test_session.get",
  doc: null,
  endpoint: { method: "GET", path: "/development/test-sessions/:id" },
  permission: "member",
  input: "{ id: string }",
  output: "TestSessionDetailWire",
  typeImports: [{ from: "../functions/wire.function", names: ["TestSessionDetailWire"] }],
  handler: { file: "../actions/api-tests.action", export: "testSessionHandler" },
  meta: { risk: "L0", app: null, module: "performance", sensitive: false },
});
