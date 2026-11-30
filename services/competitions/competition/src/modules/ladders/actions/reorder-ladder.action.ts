import { defineAction } from "#lib/kit/declaration";

export const reorderLadder = defineAction({
  key: "reorder_ladder.run",
  doc: `A manager re-seeds the ladder by hand (a new season, a correction). Refused while a challenge
is open — its places would no longer mean anything — and always audited with the reason.`,
  endpoint: { method: "PUT", path: "/competition/ladders/:id/order" },
  permission: "member",
  idempotency: { op: "reorderLadder" },
  audit: { action: "ladder.reordered" },
  before: { file: "./ladders", export: "beforeReorderLadder" },
  finish: { file: "./ladders", export: "finishReorderLadder", caller: true },
  input: "ReorderLadderRequest",
  output: "LadderDetailWire",
  typeImports: [
    { from: "../../competition/functions/wire", names: ["LadderDetailWire"] },
    { from: "./ladders", names: ["ReorderLadderRequest"] },
  ],
  handler: { file: "./ladders", export: "reorderLadderHandler" },
  meta: { risk: "L1", app: null, module: "competition", sensitive: false },
});
