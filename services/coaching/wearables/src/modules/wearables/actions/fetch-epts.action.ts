// Academorix file contract:
// Purpose: Confirm a quote (the cost was shown) and queue the paid fetch.
// Boundary: what fetch-epts.action declares and nothing the rest of the wearables module owns.
// Runtime: node
// Governing contract: apps/docs/src/internal/standards/member-standard-2026-11.md

import { defineAction } from "../../../../../../lib/kit/declaration";

/** Confirm a quote (the cost was shown) and queue the paid fetch. */
export const fetchEpts = defineAction({
  key: "fetch_epts.run",
  doc: "Confirm a quote (the cost was shown) and queue the paid fetch. Returns `preparing`.",
  endpoint: { method: "POST", path: "/wearables/epts/fetch" },
  permission: "member", // requireForAthlete(wearables.epts.fetch) inside the transaction, inside the replay
  idempotency: { op: "fetchEpts" },
  audit: { action: "epts_request.confirmed" },
  prepare: { file: "../../../../epts", export: "prepareFetchRequest" },
  afterCommit: { file: "../../../../epts", export: "publishEptsJob" },
  input: "FetchEptsRequest",
  output: "EptsTimelineWire",
  typeImports: [
    { from: "../../../../epts", names: ["FetchEptsRequest"] },
    { from: "../../../../epts-view", names: ["EptsTimelineWire"] },
  ],
  handler: { file: "../../../../epts", export: "fetchEptsHandler" },
  meta: { risk: "L2", module: "wearables" }, // gate first (ACA-2583)
});
