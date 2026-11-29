import { defineAction } from "../../../../../../lib/kit/declaration";

export const challengeLadderPlayer = defineAction({
  key: "challenge_ladder_player.run",
  doc: `A challenge inside the ladder's window: a player a few places above, no rematch too soon,
one open challenge at a time (the ladder's rules). A manager may challenge for anyone; a
player or their guardian only for themselves.`,
  endpoint: { method: "POST", path: "/competition/ladders/:id/challenges" },
  permission: "member",
  idempotency: { op: "challengeLadderPlayer" },
  audit: { action: "ladder_challenge.created" },
  finish: { file: "../actions/ladders", export: "finishChallengeLadderPlayer", caller: true },
  input: "ChallengeRequest",
  output: "LadderDetailWire",
  typeImports: [
    { from: "../../competition/functions/wire", names: ["LadderDetailWire"] },
    { from: "../actions/ladders", names: ["ChallengeRequest"] },
  ],
  handler: { file: "../actions/ladders", export: "challengeLadderPlayerHandler" },
  meta: { risk: "L1", app: null, module: "competition", sensitive: false },
});
