// Academorix file contract:
// Purpose: An athlete's or a team's imported sessions (newest first, at most 100).
// Boundary: what wearable-sessions.query declares and nothing the rest of the wearables module owns.
// Runtime: node
// Governing contract: apps/docs/src/internal/standards/member-standard-2026-11.md

import { defineQuery } from "../../../../../../lib/kit/declaration";

/** An athlete's or a team's imported sessions (newest first, at most 100). */
export const wearableSessions = defineQuery({
  key: "wearable_session.list",
  doc: "An athlete's or a team's imported sessions (newest first, at most 100).",
  endpoint: { method: "GET", path: "/wearables/sessions" },
  permission: "member",
  prepare: { file: "../../../../sessions", export: "prepareSessions" }, // "athleteId or teamId is required"
  finish: { file: "../../../../sessions", export: "finishWearableSessions" },
  input: "SessionsQuery",
  output: "{ sessions: WearableSessionRowWire[] }",
  typeImports: [
    { from: "../../../../sessions", names: ["SessionsQuery", "WearableSessionRowWire"] },
  ],
  handler: { file: "../../../../sessions", export: "wearableSessionsHandler" },
  meta: { risk: "L1", module: "wearables" }, // gate first (ACA-2583)
});
