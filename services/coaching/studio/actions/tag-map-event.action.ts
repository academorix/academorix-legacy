import { defineAction } from "#lib/kit/declaration";

export const tagMapEvent = defineAction({
  key: "tag_map_event.run",
  doc: "Tag one event (the second tap of two-tap tagging).",
  endpoint: { method: "POST", path: "/studio/map-events" },
  permission: "member",
  idempotency: { op: "tagMapEvent" },
  audit: null,
  prepare: {
    file: "../event-map",
    export: "prepareTagMapEvent",
    caller: true,
  },
  before: { file: "../event-map", export: "beforeTagMapEvent" },
  finish: { file: "../event-map", export: "finishTagMapEvent" },
  input: "TagRequest",
  output: "MapEventWire",
  typeImports: [{ from: "../event-map", names: ["MapEventWire", "TagRequest"] }],
  handler: { file: "../event-map", export: "tagMapEventHandler" },
  meta: { module: "studio", risk: "L1", app: null, sensitive: false },
});
