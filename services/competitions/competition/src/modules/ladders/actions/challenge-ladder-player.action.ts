import { defineAction } from "#lib/kit/declaration";

export const challengeLadderPlayer = defineAction({
  key: "challenge_ladder_player.run",
  doc: `A challenge inside the ladder's window: a player a few places above, no rematch too soon,
one open challenge at a time (the ladder's rules). A manager may challenge for anyone; a
player or their guardian only for themselves.`,
  endpoint: { method: "POST", path: "/competition/ladders/:id/challenges" },
  permission: "member",
  idempotency: { op: "challengeLadderPlayer" },
  audit: { action: "ladder_challenge.created" },
  finish: { file: "./ladders.action", export: "finishChallengeLadderPlayer", caller: true },
  input: "ChallengeRequest",
  output: "LadderDetailWire",
  typeImports: [
    { from: "../../competition/functions/wire.function", names: ["LadderDetailWire"] },
    { from: "./ladders.action", names: ["ChallengeRequest"] },
  ],
  handler: { file: "./ladders.action", export: "challengeLadderPlayerHandler" },
  meta: { risk: "L1", app: null, module: "competition", sensitive: false },
});
