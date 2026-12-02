import { defineAction } from "#lib/kit/declaration";

export const createLadder = defineAction({
  key: "ladder.create",
  doc: "Creates a ladder with its starting order. Managers only; head-to-head sports only.",
  endpoint: { method: "POST", path: "/competition/ladders" },
  permission: "member",
  idempotency: { op: "createLadder" },
  audit: { action: "ladder.saved" },
  finish: { file: "./ladders.action", export: "finishCreateLadder", caller: true },
  input: "CreateLadderRequest",
  output: "LadderDetailWire",
  typeImports: [
    { from: "../../competition/functions/wire.function", names: ["LadderDetailWire"] },
    { from: "./ladders.action", names: ["CreateLadderRequest"] },
  ],
  handler: { file: "./ladders.action", export: "createLadderHandler" },
  meta: { risk: "L1", app: null, module: "competition", sensitive: false },
});
