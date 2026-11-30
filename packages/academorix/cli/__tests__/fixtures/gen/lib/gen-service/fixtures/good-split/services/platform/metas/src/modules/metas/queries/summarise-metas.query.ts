import { defineQuery } from "../../../../../../platform/service-kit/kit/declaration";

export const summariseMetas = defineQuery({
  key: "summarise_metas.get",
  doc: "A read whose `meta` only feeds the catalogue: nothing is written into the wrapper.",
  endpoint: { method: "GET", path: "/metas/summary" },
  permission: "member",
  input: null,
  output: "{ count: number }",
  typeImports: [],
  handler: { file: "../../../metas", export: "summariseMetasHandler" },
  meta: { risk: "L0", actors: ["user", "agent"], app: null, sensitive: false },
});
