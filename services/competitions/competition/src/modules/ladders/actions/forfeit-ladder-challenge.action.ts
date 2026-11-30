import { defineAction } from "#lib/kit/declaration";

export const forfeitLadderChallenge = defineAction({
  key: "forfeit_ladder_challenge.run",
  doc: `A walkover. The defender forfeits once the play-by time has passed (the challenger takes the
place); before that, or for a challenger who gives up, a manager decides.`,
  endpoint: { method: "PUT", path: "/competition/ladder-challenges/:challengeId/forfeit" },
  permission: "member",
  idempotency: { op: "forfeitLadderChallenge" },
  audit: null,
  before: { file: "./ladders", export: "beforeForfeitLadderChallenge" },
  finish: {
    file: "./ladders",
    export: "finishForfeitLadderChallenge",
    caller: true,
    request: true,
  },
  input: "LadderForfeitRequest",
  output: "LadderDetailWire",
  typeImports: [
    { from: "../../competition/functions/wire", names: ["LadderDetailWire"] },
    { from: "./ladders", names: ["LadderForfeitRequest"] },
  ],
  handler: { file: "./ladders", export: "forfeitLadderChallengeHandler" },
  meta: { risk: "L1", app: null, module: "competition", sensitive: false },
});
