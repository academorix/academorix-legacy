import { defineQuery } from "../../../../../../lib/kit/declaration";

/** What a renderer draws: a published version only, for any member of the academy. */
export const getPublishedForm = defineQuery({
  key: "published_form.get",
  doc: "What a renderer draws: a published version only, for any member of the academy.",
  endpoint: { method: "GET", path: "/forms/:key" },
  permission: "member",
  prepare: { file: "../services/forms-handlers.service", export: "prepareKey" },
  input: "GetPublishedRequest",
  output: "FormVersionWire",
  typeImports: [{ from: "../../../../wire", names: ["FormVersionWire", "GetPublishedRequest"] }],
  handler: { file: "../services/forms-handlers.service", export: "getPublishedFormHandler" },
});
