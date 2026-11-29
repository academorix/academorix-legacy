// Academorix file contract:
// Purpose: One athlete's Footbar link as the family / athlete / coach sees it.
// Boundary: what footbar-status.query declares and nothing the rest of the wearables module owns.
// Runtime: node
// Governing contract: apps/docs/src/internal/standards/member-standard-2026-11.md

import { defineQuery } from "../../../../../../lib/kit/declaration";

/** One athlete's Footbar link as the family / athlete / coach sees it. */
export const footbarStatus = defineQuery({
  key: "footbar_status.get",
  doc: "One athlete's Footbar link as the family / athlete / coach sees it.",
  endpoint: { method: "GET", path: "/wearables/footbar/status/:athleteId" },
  permission: "member", // the rule is requireForAthlete(wearables.view) on the placement rows, inside the transaction
  prepare: { file: "../../../../connect", export: "prepareAthleteId" }, // fromPublicId("athlete", ...)
  finish: { file: "../../../../connect", export: "finishConnectionView" },
  input: "{ athleteId: string }",
  output: "WearableConnectionViewWire",
  typeImports: [{ from: "../../../../connect", names: ["WearableConnectionViewWire"] }],
  handler: { file: "../../../../connect", export: "footbarStatusHandler" },
  meta: { risk: "L1", module: "wearables" }, // gate first (ACA-2583)
});
