import { defineAction } from "#lib/kit/declaration";

export const confirmFullTime = defineAction({
  key: "full_time.confirm",
  doc: `Full time, once: the log's score and our scorers become the fixture's result (the same rules
as entering it by hand), under the result's version lock. A cup draw still needs its decider
on the result screen.`,
  endpoint: { method: "POST", path: "/competition/fixtures/:fixtureId/full-time/confirm" },
  permission: "member",
  idempotency: { op: "confirmFullTime" },
  audit: { action: "match.full_time_confirmed" },
  prepare: { file: "../events/match-events.event", export: "prepareConfirmFullTime", async: true },
  afterCommit: { file: "../events/match-events.event", export: "afterCommitConfirmFullTime" },
  finish: { file: "../events/match-events.event", export: "finishConfirmFullTime", caller: true },
  input: "ConfirmRequest",
  output: "MatchLogWire",
  typeImports: [
    { from: "../../competition/functions/wire.function", names: ["MatchLogWire"] },
    { from: "../events/match-events.event", names: ["ConfirmRequest"] },
  ],
  handler: { file: "../events/match-events.event", export: "confirmFullTimeHandler" },
  meta: { risk: "L1", app: null, module: "competition", sensitive: false },
});
