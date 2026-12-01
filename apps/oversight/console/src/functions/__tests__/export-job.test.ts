import assert from "node:assert/strict";
import { test } from "node:test";

import {
  cutOf,
  exportAction,
  exportLine,
  exportReasonKey,
  fallbackFileName,
  fileHasExpired,
  isMaking,
  isRetryableReason,
  minutesLeft,
  type ExportView,
  type JobLike,
} from "../export-job.function.ts";

const job = (over: Partial<JobLike> = {}): JobLike => ({
  state: "queued",
  suppression: null,
  ...over,
});
const view = (phase: ExportView["phase"], j: JobLike | null, reason: string | null = null) => ({
  phase,
  job: j,
  reason,
});

test("an export's line is the word of where it stands", () => {
  assert.equal(exportLine(view("idle", null)), "idle");
  assert.equal(exportLine(view("requesting", null)), "requesting");
  assert.equal(exportLine(view("waiting", job({ state: "queued" }))), "queued");
  assert.equal(exportLine(view("waiting", job({ state: "running" }))), "running");
  assert.equal(exportLine(view("ready", job({ state: "ready" }))), "ready");
  assert.equal(exportLine(view("cancelled", job({ state: "cancelled" }))), "cancelled");
  assert.equal(exportLine(view("expired", job({ state: "expired" }))), "expired");
  assert.equal(exportLine(view("failed", job({ state: "failed" }), "too_many_rows")), "failed");
});

test("a file the server refused to write for a small count is said apart: suppressed", () => {
  assert.equal(
    exportLine(view("failed", job({ state: "failed" }), "suppression_violation")),
    "suppressed",
  );
  // Suppressed is never retried: asking again would only be refused again.
  assert.equal(exportAction("suppressed", "suppression_violation"), "none");
});

test("only the lines before the file is there are busy", () => {
  for (const line of ["requesting", "queued", "running"] as const)
    assert.equal(isMaking(line), true);
  for (const line of ["ready", "failed", "suppressed", "cancelled", "expired", "idle"] as const)
    assert.equal(isMaking(line), false);
});

test("the status leads with one action", () => {
  assert.equal(exportAction("queued", null), "cancel");
  assert.equal(exportAction("running", null), "cancel");
  assert.equal(exportAction("ready", null), "download");
  assert.equal(exportAction("expired", null), "remake");
  assert.equal(exportAction("cancelled", null), "remake");
  assert.equal(exportAction("failed", "storage_unavailable"), "retry");
  assert.equal(exportAction("failed", "poll_timeout"), "retry");
  // A request that asks for more than the server makes is not mended by asking again.
  assert.equal(exportAction("failed", "too_many_rows"), "none");
  assert.equal(exportAction("failed", "unsupported_format"), "none");
  assert.equal(exportAction("idle", null), "none");
});

test("a reason is a known key or unknown", () => {
  assert.equal(exportReasonKey("too_many_rows"), "too_many_rows");
  assert.equal(exportReasonKey("too_many_exports"), "too_many_exports");
  assert.equal(exportReasonKey("something_else"), "unknown");
  assert.equal(exportReasonKey(null), "unknown");
  assert.equal(isRetryableReason("something_else"), true);
  assert.equal(isRetryableReason("permission_denied"), false);
});

test("what suppression cut is told only when something was cut", () => {
  assert.equal(cutOf(null), null);
  assert.equal(cutOf(job()), null);
  assert.equal(cutOf(job({ suppression: { underFloor: 0, hidden: 0 } })), null);
  assert.deepEqual(cutOf(job({ suppression: { underFloor: 2, hidden: 3 } })), {
    underFloor: 2,
    hidden: 3,
  });
});

test("minutes left of a ready file never go below zero", () => {
  const now = Date.parse("2026-11-14T12:00:00Z");
  assert.equal(minutesLeft(undefined, now), null);
  assert.equal(minutesLeft("not a date", now), null);
  assert.equal(minutesLeft("2026-11-14T12:10:00Z", now), 10);
  assert.equal(minutesLeft("2026-11-14T12:00:30Z", now), 1);
  assert.equal(minutesLeft("2026-11-14T11:00:00Z", now), 0);
  assert.equal(fileHasExpired("2026-11-14T11:00:00Z", now), true);
  assert.equal(fileHasExpired("2026-11-14T12:10:00Z", now), false);
  assert.equal(fileHasExpired(undefined, now), false);
});

test("the fallback file name is the surface and the day, safe to save", () => {
  assert.equal(fallbackFileName("export_register", "csv", "2026-11-14"), "register-20261114.csv");
  assert.equal(
    fallbackFileName("cases_enforcement", "pdf", "2026-11-14"),
    "cases_enforcement-20261114.pdf",
  );
  assert.equal(fallbackFileName("../x y", "csv", "2026-11-14"), "-x-y-20261114.csv");
  assert.equal(fallbackFileName("", "csv", "2026-11-14"), "export-20261114.csv");
});
