// Academorix file contract:
// Purpose: Weekly load per rostered athlete of a team (the coach's load report).
// Boundary: what team-load.query declares and nothing the rest of the wearables module owns.
// Runtime: node
// Governing contract: apps/academorix/help/src/internal/standards/member-standard-2026-11.md

import { defineQuery } from "#lib/kit/declaration";

/** Weekly load per rostered athlete of a team (the coach's load report). */
export const teamLoad = defineQuery({
  key: "team_load.list",
  doc: "Weekly load per rostered athlete of a team (the coach's load report).",
  endpoint: { method: "GET", path: "/wearables/teams/:teamId/load" },
  permission: "member",
  prepare: { file: "../services/sessions.service", export: "prepareTeamLoad" }, // fromPublicId + the week window (w, now, since)
  finish: { file: "../services/sessions.service", export: "finishTeamLoad" },
  input: "{ teamId: string; weeks?: Query<number> }",
  output: "TeamLoadWire",
  typeImports: [{ from: "../services/sessions.service", names: ["TeamLoadWire"] }],
  handler: { file: "../services/sessions.service", export: "teamLoadHandler" },
  meta: { risk: "L1", module: "wearables" }, // gate first (ACA-2583)
});
