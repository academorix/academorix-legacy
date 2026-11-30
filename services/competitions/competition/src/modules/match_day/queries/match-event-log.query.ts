import { defineQuery } from "#lib/kit/declaration";

export const matchEventLog = defineQuery({
  key: "match_event_log.get",
  doc: null,
  endpoint: { method: "GET", path: "/competition/fixtures/:fixtureId/events" },
  permission: "member",
  prepare: { file: "../events/match-events.event", export: "prepareMatchEventLog", async: true },
  input: "{ fixtureId: string }",
  output: "MatchLogWire",
  typeImports: [{ from: "../../competition/functions/wire.function", names: ["MatchLogWire"] }],
  handler: { file: "../events/match-events.event", export: "matchEventLogHandler" },
  meta: { risk: "L0", app: null, module: "competition", sensitive: false },
});
