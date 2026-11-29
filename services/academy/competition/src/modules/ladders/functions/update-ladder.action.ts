import { defineAction } from "../../../../../../lib/kit/declaration";

export const updateLadder = defineAction({
  key: "ladder.update",
  doc: "Renames a ladder or changes its challenge window. Open challenges keep their play-by time.",
  endpoint: { method: "PUT", path: "/competition/ladders/:id" },
  permission: "member",
  idempotency: { op: "updateLadder" },
  audit: { action: "ladder.saved" },
  finish: { file: "../actions/ladders", export: "finishUpdateLadder", caller: true },
  input: "UpdateLadderRequest",
  output: "LadderDetailWire",
  typeImports: [
    { from: "../../competition/functions/wire", names: ["LadderDetailWire"] },
    { from: "../actions/ladders", names: ["UpdateLadderRequest"] },
  ],
  handler: { file: "../actions/ladders", export: "updateLadderHandler" },
  meta: { risk: "L1", app: null, module: "competition", sensitive: false },
});
