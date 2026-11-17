import { defineQuery } from "../../../../../../lib/kit/declaration";

/** The `GET /wallet/passes` query (key `pass.list`). */
export const listPasses = defineQuery({
  key: "pass.list",
  doc: null,
  endpoint: { method: "GET", path: "/wallet/passes" },
  permission: "member",
  input: null,
  output: "{ items: WalletPassWire[] }",
  typeImports: [{ from: "../../../../wire", names: ["WalletPassWire"] }],
  handler: { file: "../../../../passes", export: "listPassesHandler" },
});
