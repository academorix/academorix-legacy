// Academorix file contract:
// Purpose: Purge the tokens, stop the sync, apply the retention choice.
// Boundary: what disconnect-footbar.action declares and nothing the rest of the wearables module owns.
// Runtime: node
// Governing contract: apps/docs/src/internal/standards/member-standard-2026-11.md

import { defineAction } from "../../../../../../lib/kit/declaration";

/** Purge the tokens, stop the sync, apply the retention choice. */
export const disconnectFootbar = defineAction({
  key: "disconnect_footbar.run",
  doc: "Purge the tokens, stop the sync, apply the retention choice.",
  endpoint: { method: "POST", path: "/wearables/footbar/disconnect" },
  permission: "member",
  idempotency: { op: "disconnectFootbar" },
  audit: { action: "wearable_connection.disconnected" },
  prepare: { file: "../../../../connect", export: "prepareDisconnect" },
  afterCommit: { file: "../../../../connect", export: "afterDisconnect" },
  finish: { file: "../../../../connect", export: "finishDisconnect" },
  input: "DisconnectRequest",
  output: "WearableConnectionViewWire",
  typeImports: [
    { from: "../../../../connect", names: ["DisconnectRequest", "WearableConnectionViewWire"] },
  ],
  handler: { file: "../../../../connect", export: "disconnectFootbarHandler" },
  meta: { risk: "L3", module: "wearables" }, // gate first (ACA-2583)
});
