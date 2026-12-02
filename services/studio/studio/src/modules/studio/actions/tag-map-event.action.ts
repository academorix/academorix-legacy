import { defineAction } from "#lib/kit/declaration";

export const tagMapEvent = defineAction({
  key: "tag_map_event.run",
  doc: "Tag one event (the second tap of two-tap tagging).",
  endpoint: { method: "POST", path: "/studio/map-events" },
  permission: "member",
  idempotency: { op: "tagMapEvent" },
  audit: null,
  prepare: {
    file: "../../event_maps/actions/event-map.action",
    export: "prepareTagMapEvent",
    caller: true,
  },
  before: { file: "../../event_maps/actions/event-map.action", export: "beforeTagMapEvent" },
  finish: { file: "../../event_maps/actions/event-map.action", export: "finishTagMapEvent" },
  input: "TagRequest",
  output: "MapEventWire",
  typeImports: [
    { from: "../../event_maps/actions/event-map.action", names: ["MapEventWire", "TagRequest"] },
  ],
  handler: { file: "../../event_maps/actions/event-map.action", export: "tagMapEventHandler" },
  meta: { module: "studio", risk: "L1", app: null, sensitive: false },
});
