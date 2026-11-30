import { defineQuery } from "#lib/kit/declaration";

export const athleteAssessments = defineQuery({
  key: "athlete_assessments.get",
  doc: "Every saved assessment of an athlete, newest first (notes for staff only).",
  endpoint: { method: "GET", path: "/development/athletes/:athleteId/assessments" },
  permission: "member",
  input: "{ athleteId: string }",
  output: "{ assessments: AssessmentWire[] }",
  typeImports: [{ from: "../functions/wire.function", names: ["AssessmentWire"] }],
  handler: { file: "../actions/api-cards.action", export: "athleteAssessmentsHandler" },
  meta: { risk: "L0", app: null, sensitive: false },
});
