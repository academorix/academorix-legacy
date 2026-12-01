import assert from "node:assert/strict";
import { test } from "node:test";

import type { ImportCheck } from "#components/platform/import-drawer-model";
import {
  canFinish,
  canImportRound,
  completeTotals,
  failedSheets,
  initialWorkbook,
  isUnlocked,
  openSheets,
  pickSheet,
  reached,
  readySheets,
  doneSheets,
  roundSheets,
  sheetKey,
  sheetPhase,
  unmappedRequired,
  waitingFor,
  workbookReducer,
  type SheetId,
  type WorkbookAction,
  type WorkbookState,
} from "../workbook-model";

const report = (over: Partial<ImportCheck> = {}): ImportCheck => ({
  total: 3,
  valid: 3,
  invalid: 0,
  fileErrors: [],
  ignoredColumns: [],
  rows: [],
  ...over,
});
const run = (actions: WorkbookAction[], from = initialWorkbook()): WorkbookState =>
  actions.reduce(workbookReducer, from);
const fill = (...ids: SheetId[]): WorkbookAction[] =>
  ids.map((sheet) => ({ type: "text", sheet, csv: "a\r\n1", fileName: "" }));
const phases = (s: WorkbookState) =>
  Object.fromEntries((Object.keys(s) as SheetId[]).map((id) => [id, sheetPhase(s, id)]));

test("an empty workbook has nothing to do", () => {
  const s = initialWorkbook();
  assert.deepEqual(roundSheets(s), []);
  assert.equal(canImportRound(s), false);
  assert.ok(Object.values(phases(s)).every((p) => p === "empty"));
});

test("a sheet waits for the sheets it names; independent sheets go in the same round", () => {
  const s = run(fill("teams", "athletes", "guardians", "staff"));
  assert.deepEqual(phases(s), {
    teams: "checking",
    athletes: "waiting",
    guardians: "waiting",
    staff: "checking",
  });
  assert.deepEqual(roundSheets(s), ["teams", "staff"]);
  assert.equal(isUnlocked(s, "athletes"), false);
});

test("an empty sheet does not hold its dependants back", () => {
  const s = run(fill("athletes", "guardians"));
  assert.deepEqual(roundSheets(s), ["athletes"]);
  assert.equal(isUnlocked(s, "athletes"), true);
});

test("a round is importable once every sheet in it is checked and one has ready rows", () => {
  let s = run(fill("teams", "staff"));
  assert.equal(canImportRound(s), false);
  s = run([{ type: "report", sheet: "teams", report: report() }], s);
  assert.equal(canImportRound(s), false);
  s = run([{ type: "report", sheet: "staff", report: report({ valid: 0, invalid: 3 }) }], s);
  assert.equal(sheetPhase(s, "staff"), "fix");
  assert.deepEqual(readySheets(s), ["teams"]);
  assert.equal(canImportRound(s), true);
});

test("a file-level error or no ready row needs a fix; a check error too", () => {
  let s = run(fill("teams"));
  s = run([{ type: "report", sheet: "teams", report: report({ fileErrors: ["no header"] }) }], s);
  assert.equal(sheetPhase(s, "teams"), "fix");
  s = run([{ type: "checkError", sheet: "teams", message: "offline" }], s);
  assert.equal(sheetPhase(s, "teams"), "fix");
  assert.equal(canImportRound(s), false);
});

test("importing a sheet unlocks the next round", () => {
  let s = run(fill("teams", "athletes"));
  s = run(
    [
      { type: "report", sheet: "teams", report: report() },
      { type: "committed", sheet: "teams", result: { created: 3, skipped: 0 } },
    ],
    s,
  );
  assert.equal(sheetPhase(s, "teams"), "imported");
  assert.deepEqual(roundSheets(s), ["athletes"]);
  assert.deepEqual(openSheets(s), ["athletes"]);
});

test("a queued import holds its dependants until the job ends", () => {
  let s = run(fill("teams", "athletes"));
  s = run(
    [
      {
        type: "committed",
        sheet: "teams",
        result: { created: 0, skipped: 0, queued: true, jobId: "job_1" },
      },
    ],
    s,
  );
  assert.equal(sheetPhase(s, "teams"), "running");
  assert.equal(sheetPhase(s, "athletes"), "waiting");
  s = run([{ type: "jobEnded", sheet: "teams", ok: true, created: 40 }], s);
  assert.equal(sheetPhase(s, "teams"), "imported");
  assert.equal(sheetPhase(s, "athletes"), "checking");
  assert.equal(completeTotals(s).created, 40);
});

test("a failed job leaves its dependants waiting", () => {
  let s = run(fill("teams", "athletes"));
  s = run([{ type: "jobEnded", sheet: "teams", ok: false, created: 0 }], s);
  assert.equal(sheetPhase(s, "teams"), "failed");
  assert.equal(sheetPhase(s, "athletes"), "waiting");
});

test("a failed sheet can be tried again or left out, and Validate can still finish", () => {
  let s = run(fill("teams", "athletes", "guardians"));
  s = run([{ type: "jobEnded", sheet: "teams", ok: false, created: 0 }], s);
  // Nothing can run: teams failed, athletes and guardians wait behind it.
  assert.deepEqual(failedSheets(s), ["teams"]);
  assert.deepEqual(roundSheets(s), []);
  assert.equal(canImportRound(s), false);
  assert.equal(canFinish(s), true);
  assert.deepEqual(doneSheets(s), ["teams"]);

  // Try again: same text, back in the round, checked afresh; the dependants keep waiting.
  const again = run([{ type: "retry", sheet: "teams" }], s);
  assert.equal(sheetPhase(again, "teams"), "checking");
  assert.equal(again.teams.csv, s.teams.csv);
  assert.equal(again.teams.report, null);
  assert.deepEqual(roundSheets(again), ["teams"]);
  assert.equal(sheetPhase(again, "athletes"), "waiting");
  assert.equal(canFinish(again), false);

  // Leave the failed sheet out: what named it is checked against what is already there.
  const out = run([{ type: "skip", sheet: "teams" }], s);
  assert.deepEqual(failedSheets(out), []);
  assert.equal(sheetPhase(out, "athletes"), "checking");
  assert.equal(canFinish(out), false);

  // Leave everything behind it out too: nothing left to run, Complete is reachable.
  const all = run(
    [
      { type: "skip", sheet: "athletes" },
      { type: "skip", sheet: "guardians" },
    ],
    out,
  );
  assert.equal(canFinish(all), true);
});

test("a retry only changes a failed sheet; a running import blocks finishing", () => {
  let s = run(fill("teams"));
  assert.equal(run([{ type: "retry", sheet: "teams" }], s), s);
  s = run(
    [
      {
        type: "committed",
        sheet: "teams",
        result: { created: 0, skipped: 0, queued: true, jobId: "j" },
      },
    ],
    s,
  );
  assert.equal(canFinish(s), false);
});

test("leaving a sheet out unlocks what names it", () => {
  const s = run([...fill("teams", "athletes"), { type: "skip", sheet: "teams" }]);
  assert.equal(sheetPhase(s, "teams"), "skipped");
  assert.equal(sheetPhase(s, "athletes"), "checking");
});

test("changing the text or the mapping drops the earlier check", () => {
  let s = run(fill("teams"));
  s = run([{ type: "report", sheet: "teams", report: report() }], s);
  assert.equal(sheetPhase(s, "teams"), "ready");
  s = run([{ type: "mapping", sheet: "teams", mapping: { name: 0 } }], s);
  assert.equal(s.teams.report, null);
  s = run([{ type: "report", sheet: "teams", report: report() }], s);
  s = run([{ type: "text", sheet: "teams", csv: "b\r\n2", fileName: "x.csv" }], s);
  assert.equal(s.teams.report, null);
  assert.equal(s.teams.fileName, "x.csv");
});

test("reset empties a sheet", () => {
  const s = run([...fill("staff"), { type: "reset", sheet: "staff" }]);
  assert.equal(sheetPhase(s, "staff"), "empty");
});

test("reached counts ready athlete, guardian and staff rows of the chosen sheets only", () => {
  let s = run(fill("athletes", "staff"));
  s = run(
    [
      { type: "report", sheet: "athletes", report: report({ valid: 12 }) },
      { type: "report", sheet: "staff", report: report({ valid: 2 }) },
    ],
    s,
  );
  assert.deepEqual(reached(s, ["athletes", "staff"]), { athletes: 12, guardians: 0, staff: 2 });
  assert.deepEqual(reached(s, ["staff"]), { athletes: 0, guardians: 0, staff: 2 });
});

test("complete totals add the sheets' results", () => {
  const s = run([
    { type: "committed", sheet: "teams", result: { created: 3, skipped: 1 } },
    {
      type: "committed",
      sheet: "athletes",
      result: {
        created: 10,
        skipped: 0,
        failed: [{ line: 4, reason: "x" }],
        incomplete: [{ line: 5, reason: "y" }],
      },
    },
  ]);
  assert.deepEqual(completeTotals(s), { created: 13, skipped: 1, failed: 1, incomplete: 1 });
});

test("required columns without a column are listed; keys derive from the workbook key", () => {
  assert.deepEqual(unmappedRequired(["name", "branch"], { name: 0, branch: -1 }), ["branch"]);
  assert.deepEqual(unmappedRequired(["name"], { name: 0 }), []);
  assert.equal(sheetKey("abc", "guardians"), "abc:guardians");
});

test("a queued import with no job to follow counts as done", () => {
  const s = run([
    { type: "committed", sheet: "teams", result: { created: 0, skipped: 0, queued: true } },
  ]);
  assert.equal(sheetPhase(s, "teams"), "imported");
});

test("waitingFor names the dependency still open; pickSheet keeps an allowed choice", () => {
  const s = run(fill("teams", "athletes"));
  assert.equal(waitingFor(s, "athletes"), "teams");
  assert.equal(waitingFor(s, "teams"), null);
  assert.equal(pickSheet(["staff", "teams"], "teams"), "teams");
  assert.equal(pickSheet(["staff", "teams"], "guardians"), "staff");
  assert.equal(pickSheet([], "guardians"), "guardians");
});
