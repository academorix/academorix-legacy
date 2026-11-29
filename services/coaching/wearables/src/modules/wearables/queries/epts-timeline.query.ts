// Academorix file contract:
// Purpose: The latest timeline for a session (null before any confirmed fetch).
// Boundary: what epts-timeline.query declares and nothing the rest of the wearables module owns.
// Runtime: node
// Governing contract: apps/docs/src/internal/standards/member-standard-2026-11.md

import { defineQuery } from "../../../../../../lib/kit/declaration";

/** The latest timeline for a session (null before any confirmed fetch). */
export const eptsTimeline = defineQuery({
  key: "epts_timeline.get",
  doc: "The latest timeline for a session (null before any confirmed fetch).",
  endpoint: { method: "GET", path: "/wearables/epts/timeline/:wearableSessionId" },
  permission: "member",
  prepare: { file: "../../../../epts", export: "prepareTimelineRequest" },
  input: "{ wearableSessionId: string }",
  output: "{ timeline: EptsTimelineWire | null }",
  typeImports: [{ from: "../../../../epts-view", names: ["EptsTimelineWire"] }],
  handler: { file: "../../../../epts", export: "eptsTimelineHandler" },
  meta: { risk: "L1", module: "wearables" }, // gate first (ACA-2583)
  // fits the generator as it is today
});
