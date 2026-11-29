import { defineAction } from "../../../../../../lib/kit/declaration";

export const reorderLadder = defineAction({
  key: "reorder_ladder.run",
  doc: `A manager re-seeds the ladder by hand (a new season, a correction). Refused while a challenge
is open — its places would no longer mean anything — and always audited with the reason.`,
  endpoint: { method: "PUT", path: "/competition/ladders/:id/order" },
  permission: "member",
  idempotency: { op: "reorderLadder" },
  audit: { action: "ladder.reordered" },
  before: { file: "../actions/ladders", export: "beforeReorderLadder" },
  finish: { file: "../actions/ladders", export: "finishReorderLadder", caller: true },
  input: "ReorderLadderRequest",
  output: "LadderDetailWire",
  typeImports: [
    { from: "../../competition/functions/wire", names: ["LadderDetailWire"] },
    { from: "../actions/ladders", names: ["ReorderLadderRequest"] },
  ],
  handler: { file: "../actions/ladders", export: "reorderLadderHandler" },
  meta: { risk: "L1", app: null, module: "competition", sensitive: false },
});
