// Academorix file contract:
// Purpose: One session with its metrics and EPTS timeline (if fetched).
// Boundary: what wearable-session.query declares and nothing the rest of the wearables module owns.
// Runtime: node
// Governing contract: apps/docs/src/internal/standards/member-standard-2026-11.md

import { defineQuery } from "../../../../../../lib/kit/declaration";

/** One session with its metrics and EPTS timeline (if fetched). */
export const wearableSession = defineQuery({
  key: "wearable_session.get",
  doc: "One session with its metrics and EPTS timeline (if fetched).",
  endpoint: { method: "GET", path: "/wearables/sessions/:id" },
  permission: "member",
  prepare: { file: "../../../../sessions", export: "prepareWearableSessionId" },
  finish: { file: "../../../../sessions", export: "finishWearableSession" },
  input: "{ id: string }",
  output: "WearableSessionDetailWire",
  typeImports: [{ from: "../../../../sessions", names: ["WearableSessionDetailWire"] }],
  handler: { file: "../../../../sessions", export: "wearableSessionHandler" },
  meta: { risk: "L1", module: "wearables" }, // gate first (ACA-2583)
});
