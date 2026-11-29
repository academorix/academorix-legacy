import { defineQuery } from "../../../../../../lib/kit/declaration";

export const gradingReadiness = defineQuery({
  key: "grading_readiness.get",
  doc: 'A graded team\'s students and where each stands — "ready to grade" first.',
  endpoint: { method: "GET", path: "/development/teams/:teamId/grading-readiness" },
  permission: "member",
  input: "{ teamId: string }",
  output: "GradingReadinessListWire",
  typeImports: [{ from: "./wire", names: ["GradingReadinessListWire"] }],
  handler: { file: "../actions/api-gradings", export: "gradingReadinessHandler" },
  meta: { risk: "L0", app: null, sensitive: false },
});
