import { defineAction } from "../../../../../../lib/kit/declaration";

export const withdrawLadderChallenge = defineAction({
  key: "withdraw_ladder_challenge.run",
  doc: "The challenger (or their guardian, or a manager) takes an open challenge back; no places move.",
  endpoint: { method: "PUT", path: "/competition/ladder-challenges/:challengeId/withdraw" },
  permission: "member",
  idempotency: { op: "withdrawLadderChallenge" },
  audit: { action: "ladder_challenge.withdrawn" },
  finish: { file: "../actions/ladders", export: "finishWithdrawLadderChallenge", caller: true },
  input: "LadderWithdrawRequest",
  output: "LadderDetailWire",
  typeImports: [
    { from: "../../competition/functions/wire", names: ["LadderDetailWire"] },
    { from: "../actions/ladders", names: ["LadderWithdrawRequest"] },
  ],
  handler: { file: "../actions/ladders", export: "withdrawLadderChallengeHandler" },
  meta: { risk: "L1", app: null, module: "competition", sensitive: false },
});
