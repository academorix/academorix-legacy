import { defineAction } from "#lib/kit/declaration";

export const updateLadder = defineAction({
  key: "ladder.update",
  doc: "Renames a ladder or changes its challenge window. Open challenges keep their play-by time.",
  endpoint: { method: "PUT", path: "/competition/ladders/:id" },
  permission: "member",
  idempotency: { op: "updateLadder" },
  audit: { action: "ladder.saved" },
  finish: { file: "./ladders.action", export: "finishUpdateLadder", caller: true },
  input: "UpdateLadderRequest",
  output: "LadderDetailWire",
  typeImports: [
    { from: "../../competition/functions/wire.function", names: ["LadderDetailWire"] },
    { from: "./ladders.action", names: ["UpdateLadderRequest"] },
  ],
  handler: { file: "./ladders.action", export: "updateLadderHandler" },
  meta: { risk: "L1", app: null, module: "competition", sensitive: false },
});
