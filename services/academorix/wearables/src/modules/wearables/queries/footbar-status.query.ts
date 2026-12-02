// Academorix file contract:
// Purpose: One athlete's Footbar link as the family / athlete / coach sees it.
// Boundary: what footbar-status.query declares and nothing the rest of the wearables module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md

import { defineQuery } from "#lib/kit/declaration";

/** One athlete's Footbar link as the family / athlete / coach sees it. */
export const footbarStatus = defineQuery({
  key: "footbar_status.get",
  doc: "One athlete's Footbar link as the family / athlete / coach sees it.",
  endpoint: { method: "GET", path: "/wearables/footbar/status/:athleteId" },
  permission: "member", // the rule is requireForAthlete(wearables.view) on the placement rows, inside the transaction
  prepare: { file: "../actions/connect.action", export: "prepareAthleteId" }, // fromPublicId("athlete", ...)
  finish: { file: "../actions/connect.action", export: "finishConnectionView" },
  input: "{ athleteId: string }",
  output: "WearableConnectionViewWire",
  typeImports: [{ from: "../actions/connect.action", names: ["WearableConnectionViewWire"] }],
  handler: { file: "../actions/connect.action", export: "footbarStatusHandler" },
  meta: { risk: "L1", module: "wearables" }, // gate first (ACA-2583)
});
