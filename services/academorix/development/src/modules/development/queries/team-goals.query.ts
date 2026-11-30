import { defineQuery } from "#lib/kit/declaration";

export const teamGoals = defineQuery({
  key: "team_goals.get",
  doc: "Staff: counts, proposals to review, behind and due soon (one team, or every team they cover).",
  endpoint: { method: "GET", path: "/development/goals-overview" },
  permission: "member",
  prepare: { file: "../actions/api-goals.action", export: "prepareTeamGoals", caller: true },
  input: '{ teamId?: Query<"teamId"> }',
  output: "TeamGoalsOverviewWire",
  typeImports: [{ from: "../functions/wire.function", names: ["TeamGoalsOverviewWire"] }],
  handler: { file: "../actions/api-goals.action", export: "teamGoalsHandler" },
  meta: { risk: "L0", app: null, module: "goals", sensitive: false },
});
