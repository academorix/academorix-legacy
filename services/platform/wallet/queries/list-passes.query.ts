import { defineQuery } from "../../../lib/kit/declaration";

export const listPasses = defineQuery({
  key: "passes.list",
  doc: null,
  endpoint: { method: "GET", path: "/wallet/passes" },
  permission: "member",
  input: null,
  output: "{ items: WalletPassWire[] }",
  typeImports: [{ from: "../endpoints", names: ["WalletPassWire"] }],
  handler: { file: "../endpoints", export: "listPassesHandler" },
  meta: { risk: "L0", app: null, sensitive: false },
});
