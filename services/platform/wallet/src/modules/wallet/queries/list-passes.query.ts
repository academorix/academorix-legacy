import { defineQuery } from "../../../../../../lib/kit/declaration";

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
