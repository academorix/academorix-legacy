import { defineQuery } from "../../../../../../lib/kit/declaration";

/** The `GET /forms/:key/draft` query (key `draft.get`). */
export const getDraft = defineQuery({
  key: "draft.get",
  doc: null,
  endpoint: { method: "GET", path: "/forms/:key/draft" },
  permission: {
    key: "settings.tenant.view",
    scope: { from: { file: "../services/forms-handlers.service", export: "academyRoot" } },
  },
  prepare: { file: "../services/forms-handlers.service", export: "prepareKey" },
  input: "{ key: string }",
  output: "FormVersionWire",
  typeImports: [{ from: "../../../../wire", names: ["FormVersionWire"] }],
  handler: { file: "../services/forms-handlers.service", export: "getDraftHandler" },
});
