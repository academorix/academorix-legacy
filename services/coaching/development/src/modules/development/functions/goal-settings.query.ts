import { defineQuery } from "../../../../../../lib/kit/declaration";

export const goalSettings = defineQuery({
  key: "goal_settings.get",
  doc: null,
  endpoint: { method: "GET", path: "/development/settings/goals" },
  permission: "member",
  prepare: { file: "../actions/api-goals", export: "prepareGoalSettings", caller: true },
  input: null,
  output: "GoalSettingsViewWire",
  typeImports: [{ from: "./wire", names: ["GoalSettingsViewWire"] }],
  handler: { file: "../actions/api-goals", export: "goalSettingsHandler" },
  meta: { risk: "L0", app: null, module: "goals", sensitive: false },
});
