import { defineQuery } from "#lib/kit/declaration";

export const athleteGoals = defineQuery({
  key: "athlete_goals.get",
  doc: null,
  endpoint: { method: "GET", path: "/development/athletes/:athleteId/goals" },
  permission: "member",
  input: "{ athleteId: string }",
  output: "AthleteGoalsWire",
  typeImports: [{ from: "../functions/wire.function", names: ["AthleteGoalsWire"] }],
  handler: { file: "../actions/api-goals.action", export: "athleteGoalsHandler" },
  meta: { risk: "L0", app: null, module: "goals", sensitive: false },
});
