import {
  ERROR_CODE_FIELD,
  JOB_CONFLICT_FIELD,
  JOB_MAX_ATTEMPTS,
  JOB_RESUME_AFTER_MS,
  JOB_STALE_MS,
} from "@academorix/domain";
import { newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { notifications } from "~encore/clients";

import type { AuthData } from "../../../../lib/auth-data";
import { makeWorld, type World } from "../../../../money/commerce/src/__tests__/test-world";
import { authAs, idem } from "../../../../lib/testing";
import { BackgroundJobRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";

/*
 * V2 / V3 on the background jobs (rows 20.3 / 20.14): duplicate refusal and exclusive locks at the
 * start, attempt fencing of progress, the sweeper's resume / fail, the member's retry, and tenant
 * isolation of all of it. The producer side (checkpoints) is in lib/queued-jobs.test.ts and the
 * people import tests.
 */

let W: World;
beforeAll(async () => {
  W = await makeWorld("bgj");
});

const key = () => `test:${newPublicId("event")}`;
const start = (over: Record<string, unknown> = {}, as: AuthData = W.owner) =>
  notifications.startBackgroundJob(
    {
      kind: "import",
      label: "Athlete import",
      total: 40,
      link: "/athletes",
      service: "people",
      ...over,
    },
    { authData: as },
  );

async function row(tenantID: string, id: string) {
  return withTenant(await getOrm(), { tenantID }, (em) =>
    em.findOneOrFail(BackgroundJobRow, { id: id as never }),
  );
}

/** Make a job look silent for `ms` (its worker stopped sending heartbeats). */
async function silence(
  tenantID: string,
  id: string,
  ms: number,
  over: Record<string, unknown> = {},
) {
  await withTenant(await getOrm(), { tenantID }, async (em) => {
    const j = await em.findOneOrFail(BackgroundJobRow, { id: id as never });
    Object.assign(j, { updatedAt: new Date(Date.now() - ms), ...over });
    await em.flush();
  });
}

const fieldsOf = (e: unknown) =>
  (e as { details?: { fields?: { field: string; message: string }[] } }).details?.fields ?? [];

describe("V3: one job per file / scope", () => {
  it("refuses a duplicate while the first runs and answers the running job", async () => {
    const dedupeKey = key();
    const first = await start({ dedupeKey });
    expect(first.conflict).toBeUndefined();
    const again = await start({ dedupeKey });
    expect(again).toEqual({
      jobId: first.jobId,
      conflict: { reason: "duplicate", jobId: first.jobId, own: true },
    });
    // Someone else in the academy: refused too, and told it is not theirs.
    const other = await start({ dedupeKey }, W.frontDesk);
    expect(other.conflict).toMatchObject({ reason: "duplicate", own: false });
    // Once it finished the same work may start again.
    await notifications.updateBackgroundJob(
      { jobId: first.jobId, status: "done" },
      { authData: W.owner },
    );
    expect((await start({ dedupeKey })).conflict).toBeUndefined();
  });

  it("holds the scope's lock: a second job of the kind on the same scope waits", async () => {
    const lockKey = key();
    const first = await start({ lockKey, dedupeKey: key() });
    const second = await start({ lockKey, dedupeKey: key() });
    expect(second.conflict).toEqual({ reason: "locked", jobId: first.jobId, own: true });
    // Another scope is free.
    expect((await start({ lockKey: key() })).conflict).toBeUndefined();
    await notifications.updateBackgroundJob(
      { jobId: first.jobId, status: "failed", error: "x" },
      { authData: W.owner },
    );
    expect((await start({ lockKey })).conflict).toBeUndefined();
  });

  it("a holder that can never finish no longer blocks: it is closed as failed", async () => {
    const lockKey = key();
    const dead = await start({ lockKey, service: null });
    await silence(W.tenantId, dead.jobId, JOB_STALE_MS + 60_000);
    const next = await start({ lockKey });
    expect(next.conflict).toBeUndefined();
    expect((await row(W.tenantId, dead.jobId)).status).toBe("failed");
  });

  it("keys never cross academies, and a job is invisible outside its academy", async () => {
    const dedupeKey = key();
    const lockKey = key();
    const mine = await start({ dedupeKey, lockKey });
    const B = await makeWorld("bgj-b");
    // Same keys in another academy: no conflict, no id of academy A leaks.
    const theirs = await start({ dedupeKey, lockKey }, B.owner);
    expect(theirs.conflict).toBeUndefined();
    expect(theirs.jobId).not.toBe(mine.jobId);
    // Academy B's owner can't read, update or retry academy A's job.
    const list = await notifications.backgroundJobs({ authData: B.owner });
    expect(list.items.some((j) => j.id === mine.jobId)).toBe(false);
    await expect(
      notifications.updateBackgroundJob({ jobId: mine.jobId, done: 5 }, { authData: B.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      notifications.retryBackgroundJob(
        { id: mine.jobId, idempotencyKey: idem() },
        { authData: B.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    // A client-chosen tenant is never honoured: the session's academy decides.
    const stray = authAs({ tenantID: W.tenantId, userID: B.owner.userID });
    await expect(
      notifications.updateBackgroundJob({ jobId: theirs.jobId, done: 1 }, { authData: stray }),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("V2: attempts fence progress", () => {
  it("an older attempt's update changes nothing and learns the current attempt", async () => {
    const job = await start();
    await withTenant(await getOrm(), { tenantID: W.tenantId }, async (em) => {
      const j = await em.findOneOrFail(BackgroundJobRow, { id: job.jobId as never });
      j.attempts = 2;
      await em.flush();
    });
    const stale = await notifications.updateBackgroundJob(
      { jobId: job.jobId, done: 30, status: "done", attempt: 1 },
      { authData: W.owner },
    );
    expect(stale).toMatchObject({ status: "running", done: 0, attempts: 2 });
    const current = await notifications.updateBackgroundJob(
      { jobId: job.jobId, done: 12, attempt: 2 },
      { authData: W.owner },
    );
    expect(current).toMatchObject({ status: "running", done: 12, attempts: 2 });
  });
});

describe("V2: the sweeper", () => {
  it("resumes a silent queued job as its next attempt and fails what can't go on", async () => {
    const resumable = await start();
    await silence(W.tenantId, resumable.jobId, JOB_RESUME_AFTER_MS + 30_000);
    const exhausted = await start();
    await silence(W.tenantId, exhausted.jobId, JOB_RESUME_AFTER_MS + 30_000, {
      attempts: JOB_MAX_ATTEMPTS,
    });
    const inRequest = await start({ service: null });
    await silence(W.tenantId, inRequest.jobId, JOB_RESUME_AFTER_MS + 30_000);
    const lost = await start({ service: null });
    await silence(W.tenantId, lost.jobId, JOB_STALE_MS + 30_000);
    const fresh = await start();

    await notifications.sweepBackgroundJobs();

    expect(await row(W.tenantId, resumable.jobId)).toMatchObject({
      status: "running",
      attempts: 2,
    });
    expect(await row(W.tenantId, exhausted.jobId)).toMatchObject({ status: "failed" });
    // An in-request job waits for the stale threshold (nothing can resume it), then fails.
    expect(await row(W.tenantId, inRequest.jobId)).toMatchObject({ status: "running" });
    expect(await row(W.tenantId, lost.jobId)).toMatchObject({ status: "failed" });
    expect(await row(W.tenantId, fresh.jobId)).toMatchObject({ status: "running", attempts: 1 });

    const inbox = await notifications.notifications({ folder: "all" }, { authData: W.owner });
    expect(inbox.items.some((n) => n.kind === "job_failed")).toBe(true);
  });
});

describe("V2: the member's retry", () => {
  it("runs a failed queued job again as its next attempt; the wire says when it can", async () => {
    const job = await start({ dedupeKey: key() });
    await notifications.updateBackgroundJob(
      { jobId: job.jobId, status: "failed", error: "Stopped at line 14", attempt: 1 },
      { authData: W.owner },
    );
    const listed = (await notifications.backgroundJobs({ authData: W.owner })).items.find(
      (j) => j.id === job.jobId,
    );
    expect(listed).toMatchObject({ status: "failed", retryable: true, attempts: 1 });
    const retried = await notifications.retryBackgroundJob(
      { id: job.jobId, idempotencyKey: idem() },
      { authData: W.owner },
    );
    expect(retried).toMatchObject({
      status: "running",
      attempts: 2,
      error: null,
      retryable: false,
    });
    // Only the member who started it.
    await expect(
      notifications.retryBackgroundJob(
        { id: job.jobId, idempotencyKey: idem() },
        { authData: W.frontDesk },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("refuses a job that ran in a request, and one whose key another job now holds", async () => {
    const inline = await start({ service: null });
    await notifications.updateBackgroundJob(
      { jobId: inline.jobId, status: "failed", error: "x" },
      { authData: W.owner },
    );
    await expect(
      notifications.retryBackgroundJob(
        { id: inline.jobId, idempotencyKey: idem() },
        { authData: W.owner },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });

    const dedupeKey = key();
    const failed = await start({ dedupeKey });
    await notifications.updateBackgroundJob(
      { jobId: failed.jobId, status: "failed", error: "x" },
      { authData: W.owner },
    );
    const running = await start({ dedupeKey });
    expect(running.conflict).toBeUndefined();
    const refused = await notifications
      .retryBackgroundJob({ id: failed.jobId, idempotencyKey: idem() }, { authData: W.owner })
      .then(
        () => null,
        (e: unknown) => e,
      );
    expect(refused).toMatchObject({ code: "already_exists" });
    expect(fieldsOf(refused)).toEqual(
      expect.arrayContaining([
        { field: ERROR_CODE_FIELD, message: "job_already_running" },
        { field: JOB_CONFLICT_FIELD, message: running.jobId },
      ]),
    );
  });
});

describe("ACA-2467: the member's discard", () => {
  it("closes a failed queued job for good, under the same rule as retry", async () => {
    const job = await start({ dedupeKey: key() });
    await notifications.updateBackgroundJob(
      { jobId: job.jobId, status: "failed", error: "Stopped at line 14", attempt: 1 },
      { authData: W.owner },
    );
    // Only the member who started it (retry's rule).
    await expect(
      notifications.discardBackgroundJob(
        { id: job.jobId, idempotencyKey: idem() },
        { authData: W.frontDesk },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    const k = idem();
    const discarded = await notifications.discardBackgroundJob(
      { id: job.jobId, idempotencyKey: k },
      { authData: W.owner },
    );
    expect(discarded).toMatchObject({ status: "failed", attempts: 1, retryable: false });
    expect(await row(W.tenantId, job.jobId)).toMatchObject({ resumable: false });
    // The same key answers the same result; a new press finds nothing left to discard.
    expect(
      await notifications.discardBackgroundJob(
        { id: job.jobId, idempotencyKey: k },
        { authData: W.owner },
      ),
    ).toMatchObject({ retryable: false });
    await expect(
      notifications.discardBackgroundJob(
        { id: job.jobId, idempotencyKey: idem() },
        { authData: W.owner },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    // And "Try again" is gone with it.
    await expect(
      notifications.retryBackgroundJob(
        { id: job.jobId, idempotencyKey: idem() },
        { authData: W.owner },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("refuses a running job, one that ran in a request, and another academy's job", async () => {
    const running = await start();
    await expect(
      notifications.discardBackgroundJob(
        { id: running.jobId, idempotencyKey: idem() },
        { authData: W.owner },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    const inline = await start({ service: null });
    await notifications.updateBackgroundJob(
      { jobId: inline.jobId, status: "failed", error: "x" },
      { authData: W.owner },
    );
    await expect(
      notifications.discardBackgroundJob(
        { id: inline.jobId, idempotencyKey: idem() },
        { authData: W.owner },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    const B = await makeWorld("bgj-discard-b");
    await expect(
      notifications.discardBackgroundJob(
        { id: running.jobId, idempotencyKey: idem() },
        { authData: B.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("an idempotency key is one job, until its queueing fails", () => {
  it("answers the first job for a repeated key, and a released key opens a new one", async () => {
    const k = key();
    const first = await start({ idempotencyKey: k });
    expect(first.replayed).toBeUndefined();
    const again = await start({ idempotencyKey: k });
    expect(again).toMatchObject({ jobId: first.jobId, replayed: true });
    // The same key from another academy is its own job.
    const B = await makeWorld("bgj-idem-b");
    expect((await start({ idempotencyKey: k }, B.owner)).jobId).not.toBe(first.jobId);
    // Its queueing failed: the job closes and lets go of the key, so the retry opens a new job.
    await notifications.updateBackgroundJob(
      {
        jobId: first.jobId,
        status: "failed",
        error: "x",
        resumable: false,
        releaseIdempotencyKey: true,
      },
      { authData: W.owner },
    );
    const retry = await start({ idempotencyKey: k });
    expect(retry.jobId).not.toBe(first.jobId);
    expect(retry.replayed).toBeUndefined();
    expect((await row(W.tenantId, first.jobId)).idempotencyKey).toBeNull();
  });

  it("only the update that fails a running job lets go of the key", async () => {
    const k = key();
    const first = await start({ idempotencyKey: k });
    // A progress update asking for it changes nothing: the live job keeps its key.
    await notifications.updateBackgroundJob(
      { jobId: first.jobId, done: 1, releaseIdempotencyKey: true },
      { authData: W.owner },
    );
    expect((await row(W.tenantId, first.jobId)).idempotencyKey).not.toBeNull();
    expect(await start({ idempotencyKey: k })).toMatchObject({
      jobId: first.jobId,
      replayed: true,
    });
    // Nor does it on a job that finished done (a finished job is final).
    await notifications.updateBackgroundJob(
      { jobId: first.jobId, status: "done" },
      { authData: W.owner },
    );
    await notifications.updateBackgroundJob(
      { jobId: first.jobId, status: "failed", error: "x", releaseIdempotencyKey: true },
      { authData: W.owner },
    );
    expect((await row(W.tenantId, first.jobId)).idempotencyKey).not.toBeNull();
    expect(await start({ idempotencyKey: k })).toMatchObject({
      jobId: first.jobId,
      replayed: true,
    });
  });
});
