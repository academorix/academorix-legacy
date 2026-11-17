import { defineQuery } from "../../../../../../lib/kit/declaration";

/** Weekly load per rostered athlete of a team (the coach's load report). */
export const teamLoad = defineQuery({
  key: "team_load.list",
  doc: "Weekly load per rostered athlete of a team (the coach's load report).",
  endpoint: { method: "GET", path: "/wearables/teams/:teamId/load" },
  permission: "member",
  prepare: { file: "../../../../sessions", export: "prepareTeamLoad" }, // fromPublicId + the week window (w, now, since)
  finish: { file: "../../../../sessions", export: "finishTeamLoad" },
  input: "{ teamId: string; weeks?: Query<number> }",
  output: "TeamLoadWire",
  typeImports: [{ from: "../../../../sessions", names: ["TeamLoadWire"] }],
  handler: { file: "../../../../sessions", export: "teamLoadHandler" },
});
