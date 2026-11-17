import { defineQuery } from "../../../../../../lib/kit/declaration";

/** Every imported session matched to one scheduled session / match. */
export const eventLoad = defineQuery({
  key: "event_load.get",
  doc: "Every imported session matched to one scheduled session / match.",
  endpoint: { method: "GET", path: "/wearables/events/:eventId/load" },
  permission: "member",
  prepare: { file: "../../../../sessions", export: "prepareEventId" },
  finish: { file: "../../../../sessions", export: "finishEventLoad" },
  input: "{ eventId: string }",
  output: "EventLoadWire",
  typeImports: [{ from: "../../../../sessions", names: ["EventLoadWire"] }],
  handler: { file: "../../../../sessions", export: "eventLoadHandler" },
});
