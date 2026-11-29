import { defineQuery } from "../../../../../../lib/kit/declaration";

export const matchLive = defineQuery({
  key: "match_live.get",
  doc: null,
  endpoint: { method: "GET", path: "/competition/fixtures/:fixtureId/live" },
  permission: "member",
  prepare: { file: "../events/match-events", export: "prepareMatchLive", async: true },
  input: "{ fixtureId: string }",
  output: "MatchLiveWire",
  typeImports: [{ from: "../../competition/functions/wire", names: ["MatchLiveWire"] }],
  handler: { file: "../events/match-events", export: "matchLiveHandler" },
  meta: { risk: "L0", app: null, module: "competition", sensitive: false },
});
