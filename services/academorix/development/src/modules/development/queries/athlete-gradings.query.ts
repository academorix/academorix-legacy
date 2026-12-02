import { defineQuery } from "#lib/kit/declaration";

export const athleteGradings = defineQuery({
  key: "athlete_gradings.get",
  doc: "An athlete's gradings (passed, not yet, absent), newest first: staff and the family.",
  endpoint: { method: "GET", path: "/development/athletes/:athleteId/gradings" },
  permission: "member",
  input: "{ athleteId: string }",
  output: "{ entries: GradingHistoryEntryWire[] }",
  typeImports: [{ from: "../functions/wire.function", names: ["GradingHistoryEntryWire"] }],
  handler: { file: "../actions/api-gradings.action", export: "athleteGradingsHandler" },
  meta: { risk: "L0", app: null, sensitive: false },
});
