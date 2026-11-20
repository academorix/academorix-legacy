import { ERROR_CODE_FIELD, JOB_CONFLICT_FIELD } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { notifications, people } from "~encore/clients";

import { BackgroundJobRow } from "../../platform/notifications/entities";
import { getOrm as notificationsOrm } from "../../platform/notifications/orm";
import { buildTestWorld, idem, letters, type TestWorld } from "./testing";

/*
 * V2 / V3 on a real queued athlete import (row 20.14): a large file is refused a second time while
 * it runs (`job_already_running`, with the running job's id), another file waits for the scope's
 * lock (`job_scope_locked`), another academy is never blocked; and a worker that stops mid-file
 * is resumed as the next attempt, carrying on from its checkpoint so every athlete is created
 * exactly once. The test calls the worker's endpoint itself, as the member who started the job
 * (what people's subscriptions do); when the test runtime also delivers the queued message, the
 * attempt lease makes the second call a no-op, so the helpers below wait on the job, not the call.
 */

let W: TestWorld;
beforeAll(async () => {
  W = await buildTestWorld("bgj");
});

const HEAD =
  "first_name,last_name,date_of_birth,gender,guardian_first_name,guardian_email,team,jersey";

/** `n` valid rows, unique to this test (a queued import has more than 25). */
function file(n: number, sfx = letters(6)) {
  const rows = Array.from(
    { length: n },
    (_, i) =>
      `Kid${letters(4)},Queued${sfx},2017-06-0${(i % 9) + 1},male,Dina,q${i}.${sfx}@example.com,,`,
  );
  return { csv: [HEAD, ...rows].join("\n"), sfx };
}

const fields = (e: unknown) =>
  (e as { details?: { fields?: { field: string; message: string }[] } }).details?.fields ?? [];

async function job(id: string) {
  return withTenant(await notificationsOrm(), { tenantID: W.tenantId }, (em) =>
    em.findOneOrFail(BackgroundJobRow, { id: id as never }),
  );
}

async function setAttempts(id: string, attempts: number) {
  await withTenant(await notificationsOrm(), { tenantID: W.tenantId }, async (em) => {
    const j = await em.findOneOrFail(BackgroundJobRow, { id: id as never });
    j.attempts = attempts;
    await em.flush();
  });
}

const count = async (sfx: string) =>
  (await people.listAthletes({ q: `Queued${sfx}`, status: "all" }, { authData: W.owner })).total;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Wait until the job is no longer running (whichever caller ran it). */
async function settled(id: string) {
  for (let i = 0; i < 1200; i++) {
    const j = await job(id);
    if (j.status !== "running") return j;
    await sleep(25);
  }
  return job(id);
}

/** Wait until no more athletes appear for the file (the stopped attempt has let go). */
async function quiet(sfx: string) {
  let last = -1;
  for (let i = 0; i < 100; i++) {
    const n = await count(sfx);
    if (n === last) return n;
    last = n;
    await sleep(400);
  }
  return last;
}

describe("V3: a queued import holds its file and its scope", () => {
  it("refuses the same file and a second import into the scope while one runs", async () => {
    const a = file(30);
    const first = await people.importAthletes(
      { idempotencyKey: idem(), csv: a.csv, dryRun: false },
      { authData: W.frontDesk },
    );
    expect(first).toMatchObject({ queued: true });
    const jobId = first.jobId!;

    const dup = await people
      .importAthletes(
        { idempotencyKey: idem(), csv: a.csv, dryRun: false },
        { authData: W.frontDesk },
      )
      .then(
        () => null,
        (e: unknown) => e,
      );
    expect(dup).toMatchObject({ code: "already_exists" });
    expect(fields(dup)).toEqual(
      expect.arrayContaining([
        { field: ERROR_CODE_FIELD, message: "job_already_running" },
        { field: JOB_CONFLICT_FIELD, message: jobId },
      ]),
    );

    // Another file into the same scope (a small one, which would run inside the request) waits.
    const small = await people
      .importAthletes(
        { idempotencyKey: idem(), csv: file(2).csv, dryRun: false },
        { authData: W.frontDesk },
      )
      .then(
        () => null,
        (e: unknown) => e,
      );
    expect(small).toMatchObject({ code: "failed_precondition" });
    expect(fields(small)).toContainEqual({ field: ERROR_CODE_FIELD, message: "job_scope_locked" });

    // Another academy is never blocked by academy A's import (its own scope, its own keys; the
    // same-key case across academies is pinned in notifications' background-jobs tests) …
    const B = await buildTestWorld("bgj-b");
    const theirs = await people.importAthletes(
      { idempotencyKey: idem(), csv: file(30).csv, dryRun: false },
      { authData: B.frontDesk },
    );
    expect(theirs).toMatchObject({ queued: true });
    expect(theirs.jobId).not.toBe(jobId);
    // …and can't see academy A's job.
    const listed = await notifications.backgroundJobs({ authData: B.frontDesk });
    expect(listed.items.some((j) => j.id === jobId)).toBe(false);

    // The worker runs it; once done, the scope is free again.
    await people.runPeopleJob({ jobId }, { authData: W.frontDesk });
    expect(await settled(jobId)).toMatchObject({ status: "done", done: 30 });
    expect(await count(a.sfx)).toBe(30);
    const after = await people.importAthletes(
      { idempotencyKey: idem(), csv: file(2).csv, dryRun: false },
      { authData: W.frontDesk },
    );
    expect(after.created).toHaveLength(2);
  }, 180_000);
});

describe("V2: a lost worker is resumed from its checkpoint", () => {
  it("the next attempt carries on where the first stopped; nothing is created twice", async () => {
    const f = file(40);
    const q = await people.importAthletes(
      { idempotencyKey: idem(), csv: f.csv, dryRun: false },
      { authData: W.frontDesk },
    );
    const jobId = q.jobId!;

    // Attempt 1 runs; once it has reported progress the sweeper "moves the job on" (as it does
    // when heartbeats stop). Attempt 1 learns that at its next report and stops without finishing.
    const first = people.runPeopleJob({ jobId, attempt: 1 }, { authData: W.frontDesk });
    for (let i = 0; i < 1200 && (await job(jobId)).done < 10; i++) await sleep(25);
    await setAttempts(jobId, 2);
    await first;
    const madeByFirst = await quiet(f.sfx);
    expect((await job(jobId)).status).toBe("running");
    expect(madeByFirst).toBeGreaterThanOrEqual(10);
    expect(madeByFirst).toBeLessThan(40);

    // A redelivery of attempt 1 does nothing; attempt 2 finishes the file from the checkpoint.
    await people.runPeopleJob({ jobId, attempt: 1 }, { authData: W.frontDesk });
    await people.runPeopleJob({ jobId, attempt: 2 }, { authData: W.frontDesk });
    expect(await settled(jobId)).toMatchObject({ status: "done", done: 40, attempts: 2 });
    expect(await count(f.sfx)).toBe(40);
  }, 180_000);
});

describe("an import's idempotency key is the same job, for good", () => {
  it("two replays at the same time answer one job, and a replay after it finished answers it too", async () => {
    const f = file(30);
    const key = idem();
    const call = () =>
      people.importAthletes(
        { idempotencyKey: key, csv: f.csv, dryRun: false },
        { authData: W.frontDesk },
      );
    // Three calls with one key at once: one job is opened, the others get its id.
    const runs = await Promise.all([call(), call(), call()]);
    const ids = new Set(runs.map((r) => r.jobId));
    expect(ids.size).toBe(1);
    expect(runs.every((r) => r.queued)).toBe(true);
    const jobId = runs[0]!.jobId!;

    await people.runPeopleJob({ jobId }, { authData: W.frontDesk });
    expect(await settled(jobId)).toMatchObject({ status: "done", done: 30 });
    expect(await count(f.sfx)).toBe(30);

    // After it finished (the file is now all duplicates) the same key still answers the job.
    const replay = await call();
    expect(replay.jobId).toBe(jobId);
    expect(await count(f.sfx)).toBe(30);
    // The key belongs to the caller: another member's call with it opens a job of their own.
    const other = await people.importAthletes(
      { idempotencyKey: key, csv: file(30).csv, dryRun: false },
      { authData: W.owner },
    );
    expect(other.jobId).not.toBe(jobId);
    // Let the other member's job finish: it holds the scope's lock while it runs.
    await people.runPeopleJob({ jobId: other.jobId! }, { authData: W.owner });
    await settled(other.jobId!);
  }, 180_000);

  it("the same key for a different file answers a conflict, never the first job", async () => {
    const key = idem();
    const a = file(30);
    const first = await people.importAthletes(
      { idempotencyKey: key, csv: a.csv, dryRun: false },
      { authData: W.frontDesk },
    );
    expect(first).toMatchObject({ queued: true });
    const other = await people
      .importAthletes(
        { idempotencyKey: key, csv: file(31).csv, dryRun: false },
        { authData: W.frontDesk },
      )
      .then(
        () => null,
        (e: unknown) => e,
      );
    expect(other).toMatchObject({ code: "failed_precondition" });
    expect(fields(other)).toContainEqual({
      field: ERROR_CODE_FIELD,
      message: "notifications_idempotency_key_reused",
    });
    // The same key and the same file still answers the first job.
    const same = await people.importAthletes(
      { idempotencyKey: key, csv: a.csv, dryRun: false },
      { authData: W.frontDesk },
    );
    expect(same.jobId).toBe(first.jobId);
    await people.runPeopleJob({ jobId: first.jobId! }, { authData: W.frontDesk });
  }, 180_000);
});
