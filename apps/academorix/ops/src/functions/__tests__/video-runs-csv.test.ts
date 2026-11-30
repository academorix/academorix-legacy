import assert from "node:assert/strict";
import { test } from "node:test";

import type { VideoRun } from "@academorix/api";

import { usdFromMicros, VIDEO_RUNS_CSV_HEAD, videoRunsCsv } from "../video-runs-csv.function.ts";

const run = (over: Partial<VideoRun> = {}): VideoRun => ({
  jobId: "vjb_1",
  tenantId: "ten_1",
  name: "Elite Sports Academy",
  runner: "batch",
  kind: "match",
  footageMinutes: 0,
  status: "succeeded",
  errorCode: null,
  attempts: 1,
  gpuSeconds: 1020,
  estimatedCostMicros: 285_175,
  createdAt: "2026-11-17T10:42:00.000Z",
  finishedAt: "2026-11-17T11:04:00.000Z",
  ...over,
});

test("the head names the nine columns", () => {
  assert.equal(
    VIDEO_RUNS_CSV_HEAD.join(","),
    "run,academy,runner,state,error_code,gpu_seconds,estimated_cost_usd,started,finished",
  );
});

test("a run is one row with the estimate in dollars", () => {
  const [head, row] = videoRunsCsv([run()]).split("\n");
  assert.equal(head, VIDEO_RUNS_CSV_HEAD.join(","));
  assert.equal(
    row,
    "vjb_1,Elite Sports Academy,batch,succeeded,,1020,0.2852,2026-11-17T10:42:00.000Z,2026-11-17T11:04:00.000Z",
  );
});

test("a failed run carries its stable code; an open run has no finish time; no academy name falls back to its id", () => {
  const rows = videoRunsCsv([
    run({ status: "failed", errorCode: "timeout", name: "", finishedAt: null }),
  ]).split("\n");
  assert.equal(rows[1], "vjb_1,ten_1,batch,failed,timeout,1020,0.2852,2026-11-17T10:42:00.000Z,");
});

test("a name that could run as a formula or holds a comma is made safe", () => {
  const rows = videoRunsCsv([
    run({ name: "=HYPERLINK(1)" }),
    run({ name: "Falcons, Dubai" }),
  ]).split("\n");
  assert.ok(rows[1]!.startsWith("vjb_1,'=HYPERLINK(1),"));
  assert.ok(rows[2]!.startsWith('vjb_1,"Falcons, Dubai",'));
});

test("a run on the CPU job has no price yet: its cost cell is empty, never 0", () => {
  const rows = videoRunsCsv([run({ runner: "cloudrun", estimatedCostMicros: null })]).split("\n");
  assert.equal(
    rows[1],
    "vjb_1,Elite Sports Academy,cloudrun,succeeded,,1020,,2026-11-17T10:42:00.000Z,2026-11-17T11:04:00.000Z",
  );
});

test("no runs is just the head", () => {
  assert.equal(videoRunsCsv([]), VIDEO_RUNS_CSV_HEAD.join(","));
});

test("micro-dollars become dollars", () => {
  assert.equal(usdFromMicros(0), "0.0000");
  assert.equal(usdFromMicros(1_006_500), "1.0065");
});
