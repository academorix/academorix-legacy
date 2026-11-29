import { defineAction } from "../../../../../../lib/kit/declaration";

export const addLadderPlayer = defineAction({
  key: "add_ladder_player.run",
  doc: "A new player joins at the bottom; a player who left before rejoins at the bottom too.",
  endpoint: { method: "POST", path: "/competition/ladders/:id/players" },
  permission: "member",
  idempotency: { op: "addLadderPlayer" },
  audit: { action: "ladder.player_added" },
  finish: { file: "../actions/ladders", export: "finishAddLadderPlayer", caller: true },
  input: "AddLadderPlayerRequest",
  output: "LadderDetailWire",
  typeImports: [
    { from: "../../competition/functions/wire", names: ["LadderDetailWire"] },
    { from: "../actions/ladders", names: ["AddLadderPlayerRequest"] },
  ],
  handler: { file: "../actions/ladders", export: "addLadderPlayerHandler" },
  meta: { risk: "L1", app: null, module: "competition", sensitive: false },
});
