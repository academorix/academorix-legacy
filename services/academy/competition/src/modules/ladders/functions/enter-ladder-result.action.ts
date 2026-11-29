import { defineAction } from "../../../../../../lib/kit/declaration";

export const enterLadderResult = defineAction({
  key: "enter_ladder_result.run",
  doc: `The match result, validated by the sport's scoring strategy (sets for a sets sport, a score
otherwise) — a ladder match needs a winner, so a level result is refused. A challenger's win
moves the order; a defender's win keeps it.`,
  endpoint: { method: "POST", path: "/competition/ladder-challenges/:challengeId/result" },
  permission: "member",
  idempotency: { op: "enterLadderResult" },
  audit: null,
  finish: {
    file: "../actions/ladders",
    export: "finishEnterLadderResult",
    caller: true,
    request: true,
  },
  input: "LadderResultRequest",
  output: "LadderDetailWire",
  typeImports: [
    { from: "../../competition/functions/wire", names: ["LadderDetailWire"] },
    { from: "../actions/ladders", names: ["LadderResultRequest"] },
  ],
  handler: { file: "../actions/ladders", export: "enterLadderResultHandler" },
  meta: { risk: "L1", app: null, module: "competition", sensitive: false },
});
