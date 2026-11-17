import { defineQuery } from "../../../../../../lib/kit/declaration";

/** \ */
export const myCases = defineQuery({
  key: "case.list_mine",
  doc: `\`GET /verification/mine\` (17.6): the caller's own identity checks in the active academy —
what an admin asked of them (staff onboarding, guardian step-up) and their part in the
academy's business check — newest first, so they can consent and start each one.`,
  endpoint: { method: "GET", path: "/verification/mine" },
  permission: "member",
  input: null,
  output: "{ items: VerificationCaseWire[] }",
  typeImports: [{ from: "../../../../wire", names: ["VerificationCaseWire"] }],
  handler: { file: "../../../../cases", export: "myCasesHandler" },
});
