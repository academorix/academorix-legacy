import { defineQuery } from "#lib/kit/declaration";

export const goal = defineQuery({
  key: "goal.get",
  doc: null,
  endpoint: { method: "GET", path: "/development/goals/:goalId" },
  permission: "member",
  input: "{ goalId: string }",
  output: "GoalDetailWire",
  typeImports: [{ from: "../functions/wire.function", names: ["GoalDetailWire"] }],
  handler: { file: "../actions/api-goals.action", export: "goalHandler" },
  meta: { risk: "L0", app: null, module: "goals", sensitive: false },
});
