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
  // fits the generator as it is today
});
