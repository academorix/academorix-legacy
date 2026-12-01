// Academorix file contract:
// Purpose: Every imported session matched to one scheduled session / match.
// Boundary: what event-load.query declares and nothing the rest of the wearables module owns.
// Runtime: node
// Governing contract: apps/academorix/help/src/internal/standards/member-standard-2026-11.md

import { defineQuery } from "#lib/kit/declaration";

/** Every imported session matched to one scheduled session / match. */
export const eventLoad = defineQuery({
  key: "event_load.get",
  doc: "Every imported session matched to one scheduled session / match.",
  endpoint: { method: "GET", path: "/wearables/events/:eventId/load" },
  permission: "member",
  prepare: { file: "../services/sessions.service", export: "prepareEventId" },
  finish: { file: "../services/sessions.service", export: "finishEventLoad" },
  input: "{ eventId: string }",
  output: "EventLoadWire",
  typeImports: [{ from: "../services/sessions.service", names: ["EventLoadWire"] }],
  handler: { file: "../services/sessions.service", export: "eventLoadHandler" },
  meta: { risk: "L1", module: "wearables" }, // gate first (ACA-2583)
});
