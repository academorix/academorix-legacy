import { defineQuery } from "../../../../../../lib/kit/declaration";

export const goalOptions = defineQuery({
  key: "goal_options.get",
  doc: null,
  endpoint: { method: "GET", path: "/development/athletes/:athleteId/goal-options" },
  permission: "member",
  input: "{ athleteId: string }",
  output: "GoalOptionsWire",
  typeImports: [{ from: "./wire", names: ["GoalOptionsWire"] }],
  handler: { file: "../actions/api-goals", export: "goalOptionsHandler" },
  meta: { risk: "L0", app: null, module: "goals", sensitive: false },
});
