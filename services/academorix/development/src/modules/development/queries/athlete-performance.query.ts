import { defineQuery } from "#lib/kit/declaration";

export const athletePerformance = defineQuery({
  key: "athlete_performance.get",
  doc: "One athlete's tests: coach / staff over a placement, a guardian, or the athlete.",
  endpoint: { method: "GET", path: "/development/athletes/:athleteId/performance" },
  permission: "member",
  input: "{ athleteId: string }",
  output: "AthletePerformanceWire",
  typeImports: [{ from: "../functions/wire.function", names: ["AthletePerformanceWire"] }],
  handler: { file: "../actions/api-tests.action", export: "athletePerformanceHandler" },
  meta: { risk: "L0", app: null, module: "performance", sensitive: false },
});
