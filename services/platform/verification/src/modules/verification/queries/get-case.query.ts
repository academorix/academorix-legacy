import { defineQuery } from "../../../../../../lib/kit/declaration";

/** The `GET /verification/cases/:id` query (key `case.get`). */
export const getCase = defineQuery({
  key: "case.get",
  doc: null,
  endpoint: { method: "GET", path: "/verification/cases/:id" },
  permission: "member",
  input: "{ id: string }",
  output: "VerificationCaseWire",
  typeImports: [{ from: "../../../../wire", names: ["VerificationCaseWire"] }],
  handler: { file: "../../../../cases", export: "getCaseHandler" },
});
