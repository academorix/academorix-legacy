import { defineAction } from "../../../lib/kit/declaration";

export const confirmFullTime = defineAction({
  key: "full_time.confirm",
  doc: `Full time, once: the log's score and our scorers become the fixture's result (the same rules
as entering it by hand), under the result's version lock. A cup draw still needs its decider
on the result screen.`,
  endpoint: { method: "POST", path: "/competition/fixtures/:fixtureId/full-time/confirm" },
  permission: "member",
  idempotency: { op: "confirmFullTime" },
  audit: { action: "match.full_time_confirmed" },
  prepare: { file: "../match-events", export: "prepareConfirmFullTime", async: true },
  afterCommit: { file: "../match-events", export: "afterCommitConfirmFullTime" },
  finish: { file: "../match-events", export: "finishConfirmFullTime", caller: true },
  input: "ConfirmRequest",
  output: "MatchLogWire",
  typeImports: [
    { from: "../wire", names: ["MatchLogWire"] },
    { from: "../match-events", names: ["ConfirmRequest"] },
  ],
  handler: { file: "../match-events", export: "confirmFullTimeHandler" },
  meta: { risk: "L1", app: null, module: "competition", sensitive: false },
});
