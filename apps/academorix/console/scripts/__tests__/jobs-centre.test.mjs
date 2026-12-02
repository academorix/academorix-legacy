#!/usr/bin/env node
/* V2 / V3: the jobs centre's rules, its catalogue, and how the shell reaches it. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  consoleLink,
  groupJobs,
  isResumed,
  jobActions,
  runningCount,
} from "../../src/components/dashboard/notifications/jobs-centre-model.ts";
import { runningJobOf } from "../../src/components/platform/errors.ts";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const locale = (l) =>
  JSON.parse(read(`../../../../../packages/figentra/i18n/assets/lang/${l}.json`));
const [en, ar, ru] = ["en", "ar", "ru"].map(locale);

const job = (over = {}) => ({
  id: "bgj_1",
  kind: "import",
  label: "Athlete import",
  status: "running",
  done: 0,
  total: 40,
  step: null,
  link: null,
  fileId: null,
  error: null,
  startedAt: "2026-11-12T08:00:00.000Z",
  finishedAt: null,
  attempts: 1,
  retryable: false,
  ...over,
});

test("running jobs first (newest started first), then the last day's finished ones", () => {
  const g = groupJobs([
    job({ id: "bgj_a", startedAt: "2026-11-12T08:00:00.000Z" }),
    job({ id: "bgj_b", status: "done", finishedAt: "2026-11-12T07:00:00.000Z" }),
    job({ id: "bgj_c", startedAt: "2026-11-12T09:00:00.000Z" }),
    job({ id: "bgj_d", status: "failed", finishedAt: "2026-11-12T09:30:00.000Z" }),
  ]);
  assert.deepEqual(
    g.running.map((j) => j.id),
    ["bgj_c", "bgj_a"],
  );
  assert.deepEqual(
    g.finished.map((j) => j.id),
    ["bgj_d", "bgj_b"],
  );
  assert.equal(runningCount([job(), job({ status: "done" })]), 1);
  assert.equal(runningCount(undefined), 0);
});

test("actions follow what the server says: file, page, retry and discard only when retryable", () => {
  assert.deepEqual(jobActions(job()), []);
  assert.deepEqual(jobActions(job({ status: "done", kind: "export", fileId: "fil_1" })), [
    "download",
  ]);
  assert.deepEqual(jobActions(job({ status: "done", link: "/people/athletes" })), ["open"]);
  assert.deepEqual(
    jobActions(job({ status: "failed", link: "/people/athletes", retryable: true })),
    ["open", "retry", "discard"],
  );
  // Not retryable (ran in a request, input gone or discarded, out of attempts): no "Try again"
  // and nothing kept to discard.
  assert.deepEqual(jobActions(job({ status: "failed", retryable: false })), []);
  // A running job's file is not offered before it is done.
  assert.deepEqual(jobActions(job({ fileId: "fil_1" })), []);
});

test("a job opens an in-app path only", () => {
  assert.equal(consoleLink("/people/athletes"), "/people/athletes");
  for (const bad of [null, "", "https://evil.example", "//evil.example", "/\\evil", "people"])
    assert.equal(consoleLink(bad), null, String(bad));
});

test("a resumed job says it carries on", () => {
  assert.equal(isResumed(job({ attempts: 2 })), true);
  assert.equal(isResumed(job({ attempts: 1 })), false);
  assert.equal(isResumed(job({ attempts: 3, status: "failed" })), false);
});

test("a job refusal names the running job only when it is the caller's own", () => {
  const err = (code, details) => ({ errorCode: code, details });
  assert.deepEqual(
    runningJobOf(err("job_already_running", [{ field: "jobId", message: "bgj_01abc" }])),
    { code: "job_already_running", jobId: "bgj_01abc" },
  );
  // Someone else's job: refused, but no id to open.
  assert.deepEqual(runningJobOf(err("job_scope_locked", [])), {
    code: "job_scope_locked",
    jobId: null,
  });
  // Anything that is not a job id is ignored.
  assert.deepEqual(
    runningJobOf(err("job_already_running", [{ field: "jobId", message: "/evil" }])),
    { code: "job_already_running", jobId: null },
  );
  assert.equal(runningJobOf(err("invalid_argument", [])), null);
  assert.equal(runningJobOf(new Error("x")), null);
});

test("every jobs centre word is in en, ar and ru, with the same placeholders", () => {
  const keys = Object.keys(en).filter(
    (k) =>
      k.startsWith("console.jobs.") ||
      [
        "job_already_running",
        "job_scope_locked",
        "notifications_job_not_retryable",
        "notifications_job_not_discardable",
      ].some((c) => k === `error.code.${c}`),
  );
  assert.ok(keys.length >= 30, `found ${keys.length}`);
  const holes = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const k of keys) {
    for (const [name, l] of [
      ["ar", ar],
      ["ru", ru],
    ]) {
      assert.ok(l[k]?.trim(), `${name} misses ${k}`);
      assert.deepEqual(holes(l[k]), holes(en[k]), `${name} ${k} placeholders`);
    }
  }
  for (const kind of ["sample_data", "import", "export", "bulk_send"])
    assert.ok(en[`console.jobs.kind.${kind}`], kind);
});

test("the shell reaches the centre: the bell mounts it, ⌘K and a job refusal open it", () => {
  const bell = read("../../src/components/dashboard/notifications/bell.tsx");
  assert.match(bell, /<JobsCentre \/>/);
  assert.match(bell, /openJobs\(\)/);
  const commands = read("../../src/components/platform/command-center/use-commands.tsx");
  assert.match(commands, /JOBS_LINK/);
  const notify = read("../../../../../packages/platform/web-ui/src/core/feedback/notify.ts");
  assert.match(notify, /runningJobOf\(e\)/);
});

test("an import run in the background opens its job in the centre (V2 item 3)", () => {
  // The drawer and its last step (the shared sheet-editor queued step, R1-47).
  const drawer =
    read("../../src/components/platform/import-drawer.tsx") +
    read("../../src/components/platform/sheet-editor/import/queued-step.tsx");
  // The queued toast, the last step and a failed job that can carry on all open the centre.
  assert.match(drawer, /openJobs\(r\.jobId\)/);
  assert.match(drawer, /openJobs\(jobId\)/);
  assert.match(drawer, /openJobs\(job\.id\)/);
  // A file already importing, or a scope held by another import, offers that job (V3).
  assert.match(drawer, /notify\.apiError\(e\)/);
});
