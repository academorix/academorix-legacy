import { newPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import {
  PORTRAIT_MAX_ATTEMPTS,
  canMovePortrait,
  checkPortraitResult,
  type PortraitResult,
  type PortraitStatus,
} from "@academorix/domain";
import { LockMode } from "@mikro-orm/core";
import { warn } from "encore.dev/log";

import { authAs } from "../../lib/synthetic-auth";
import { recordSystemAudit } from "./audit-publish";
import { PortraitEventRow, PortraitJobRow, type PortraitJobEntity } from "./entities";
import { isRetryableFailure, type PortraitFailureCode } from "./failure";
import { getOrm } from "./orm";
import { releaseInputs } from "./cleanup";
import { chargePortrait, holdCredits, refusalCode, releaseCredits } from "./credits";
import { checkFiles, readBytes, removeFiles, RESULT_PURPOSE, storeResult } from "./portrait-files";
import { portraitProvider } from "./provider";

/*
 * The portrait worker. `claimJob` takes ONE queued job across academies in a database function
 * (`mediaday_claim_job`, migration 1: `FOR UPDATE SKIP LOCKED`, tenant id and job id only);
 * `processJob` then enters the academy under its own RLS context, reads the photos for the provider
 * call only, runs the allowed provider (today the local fake), stores the portrait as a private
 * slot owned by the athlete and settles the job. A failure records a closed word and the attempts,
 * never the provider's own error text; a retryable one goes back to the queue until the attempts
 * run out. No file bytes are kept or logged.
 */

const ACTOR = "Media day";

export interface Claimed {
  tenantId: string;
  jobId: string;
}

/** Take one job (null when none waits). Everything else happens inside the academy's own context. */
export async function claimJob(): Promise<Claimed | null> {
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<{ out_tenant: string; out_job: string }[]>(
      `SELECT out_tenant, out_job FROM mediaday_claim_job()`,
    ),
  );
  const r = rows[0];
  if (!r) return null;
  return {
    tenantId: toPublicId("tenant", r.out_tenant) as string,
    jobId: toPublicId("mediadayPortrait", r.out_job) as string,
  };
}

export type Outcome = "succeeded" | "failed" | "retry" | "skipped";

type Em = Parameters<Parameters<typeof withTenant>[2]>[0];

function addEvent(
  em: Em,
  tenantId: string,
  jobId: string,
  from: PortraitStatus,
  to: PortraitStatus,
  at: Date,
) {
  if (!canMovePortrait(from, to))
    throw new Error(`mediaday: ${from} -> ${to} is not a portrait transition`);
  em.create(PortraitEventRow, {
    id: newPublicId("mediadayPortraitEvent") as never,
    tenantId: tenantId as never,
    jobId: jobId as never,
    fromStatus: from,
    toStatus: to,
    at,
    actorId: null,
  });
}

/** The row, still the attempt this worker claimed (an older worker's late settle is ignored). */
async function lockClaimed(
  em: Em,
  jobId: string,
  attempts: number,
): Promise<PortraitJobEntity | null> {
  const row = await em.findOne(
    PortraitJobRow,
    { id: jobId as never },
    { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true },
  );
  return row && row.status === "running" && row.attempts === attempts ? row : null;
}

/** Settle a failed attempt: back to the queue while a retry is worth it, else failed for good. */
async function settleFailure(
  c: Claimed,
  attempts: number,
  code: PortraitFailureCode,
): Promise<Outcome> {
  const to: PortraitStatus =
    isRetryableFailure(code) && attempts < PORTRAIT_MAX_ATTEMPTS ? "queued" : "failed";
  const done = await withTenant(await getOrm(), { tenantID: c.tenantId }, async (em) => {
    const row = await lockClaimed(em, c.jobId, attempts);
    if (!row) return null;
    const now = new Date();
    addEvent(em, c.tenantId, c.jobId, "running", to, now);
    row.status = to;
    row.failureCode = code;
    row.updatedAt = now;
    row.version += 1;
    // Backoff: a retry waits `attempts` minutes (1, then 2, ...) before the claim may take it.
    if (to === "queued") row.retryAfter = new Date(now.getTime() + attempts * 60_000);
    if (to === "failed") row.finishedAt = now;
    await em.flush();
    return { athleteId: row.athleteId as string };
  });
  if (!done) return "skipped";
  if (to === "failed")
    await recordSystemAudit(c.tenantId, ACTOR, {
      action: "portrait.failed",
      scopePath: "",
      target: { type: "portrait", id: c.jobId, athleteId: done.athleteId },
      changes: [
        { field: "status", before: "running", after: "failed", class: "internal" },
        { field: "failureCode", after: code, class: "internal" },
        { field: "attempts", after: attempts, class: "internal" },
      ],
      dedupeKey: `portrait.failed:${c.jobId}:${attempts}`,
    });
  // Failed for good: its photos go (by id), unless another live job of the athlete names them.
  if (to === "failed") await releaseInputs(c.tenantId, c.jobId, { authData: systemAuth(c) });
  return to === "failed" ? "failed" : "retry";
}

const systemAuth = (c: Claimed) => authAs({ tenantID: c.tenantId, name: ACTOR });

/** The person who asked for the portrait: the AI ledger charges, caps and alerts as them (MD-8). */
const requesterAuth = (c: Claimed, requestedBy: string | null) =>
  authAs({ tenantID: c.tenantId, name: ACTOR, ...(requestedBy ? { userID: requestedBy } : {}) });

/** Run one claimed job end to end. Never throws for a provider or file problem. */
export async function processJob(c: Claimed): Promise<Outcome> {
  const orm = await getOrm();
  const row = await withTenant(orm, { tenantID: c.tenantId }, (em) =>
    em.findOne(PortraitJobRow, { id: c.jobId as never }),
  );
  if (!row || row.status !== "running") return "skipped";
  const attempts = row.attempts;
  const athleteId = row.athleteId as string;
  const system = { authData: authAs({ tenantID: c.tenantId, name: ACTOR }) };

  await recordSystemAudit(c.tenantId, ACTOR, {
    action: "portrait.started",
    scopePath: "",
    target: { type: "portrait", id: c.jobId, athleteId },
    changes: [
      { field: "status", before: "queued", after: "running", class: "internal" },
      { field: "attempts", after: attempts, class: "internal" },
    ],
    dedupeKey: `portrait.started:${c.jobId}:${attempts}`,
  });

  // A job a dead worker kept past its last attempt ends here, as a timeout.
  if (attempts > PORTRAIT_MAX_ATTEMPTS) return settleFailure(c, attempts, "timeout");

  // The photos must still exist and be clean (a withdrawal may have removed them).
  const input = await (async () => {
    try {
      const checked = await checkFiles(
        athleteId,
        row.referenceFileId as string,
        row.kitFileIds,
        system,
      );
      const [reference, ...kit] = await Promise.all(checked.map((f) => readBytes(f, system)));
      return reference ? { reference, kit } : null;
    } catch {
      return null;
    }
  })();
  if (!input) return settleFailure(c, attempts, "files_missing");

  // Only an allowed provider runs; a thrown error is a code, never its text.
  let provider: ReturnType<typeof portraitProvider>;
  try {
    provider = portraitProvider(row.provider);
  } catch {
    return settleFailure(c, attempts, "provider_failed");
  }

  // MD-8: the shared AI ledger first. Nothing is paid to a provider while the academy's AI is off
  // or its credits are paused; the 1-credit hold is given back by every exit that is not a
  // succeeded portrait (a failed attempt is never charged), and spent by the charge below.
  const asRequester = { authData: requesterAuth(c, (row.requestedBy as string | null) ?? null) };
  let holdId: string | null;
  try {
    holdId = await holdCredits(c.jobId, asRequester.authData);
  } catch (e) {
    return settleFailure(c, attempts, refusalCode(e));
  }
  const fail = async (code: PortraitFailureCode): Promise<Outcome> => {
    await releaseCredits(c.jobId, holdId, asRequester.authData);
    return settleFailure(c, attempts, code);
  };

  let result: PortraitResult;
  try {
    result = await provider.create({ ...input, method: row.method });
  } catch {
    warn("mediaday: provider call failed", { job: c.jobId });
    return fail("provider_failed");
  }
  if (!result.ok) return fail("provider_failed");
  if (!checkPortraitResult(result, row.method).ok) {
    await provider.remove(result.providerRef).catch(() => undefined);
    return fail("result_unusable");
  }

  // Storing the portrait and settling the job: whatever throws, undo what this attempt made (the
  // provider's copy and the stored file, by id) and fail the attempt with a code, never a text.
  let resultFileId: string | null = null;
  let settled = false;
  try {
    resultFileId = await storeResult(athleteId, result.portrait, system);
    const stored = resultFileId;
    settled = await withTenant(orm, { tenantID: c.tenantId }, async (em) => {
      const locked = await lockClaimed(em, c.jobId, attempts);
      if (!locked) return false;
      const now = new Date();
      addEvent(em, c.tenantId, c.jobId, "running", "succeeded", now);
      locked.status = "succeeded";
      locked.resultFileId = stored as never;
      locked.providerRef = result.providerRef;
      locked.failureCode = null;
      locked.retryAfter = null;
      locked.finishedAt = now;
      locked.updatedAt = now;
      locked.version += 1;
      await em.flush();
      return true;
    });
  } catch {
    warn("mediaday: storing or settling a portrait failed", { job: c.jobId });
    await provider.remove(result.providerRef).catch(() => undefined);
    if (resultFileId)
      await removeFiles(athleteId, RESULT_PURPOSE, [resultFileId], system).catch(() => undefined);
    return fail("provider_failed");
  }
  if (!settled) {
    // Another worker took the job over: drop what this attempt made.
    await removeFiles(athleteId, RESULT_PURPOSE, [resultFileId], system).catch(() => undefined);
    await provider.remove(result.providerRef).catch(() => undefined);
    await releaseCredits(c.jobId, holdId, asRequester.authData);
    return "skipped";
  }
  // Settled `succeeded`: now (and only now) the portrait is charged, once, at the provider's cost.
  await chargePortrait(
    c,
    { provider: row.provider, costMicros: result.costMicros },
    holdId,
    asRequester.authData,
  );
  await recordSystemAudit(c.tenantId, ACTOR, {
    action: "portrait.succeeded",
    scopePath: "",
    target: { type: "portrait", id: c.jobId, athleteId },
    changes: [
      { field: "status", before: "running", after: "succeeded", class: "internal" },
      { field: "attempts", after: attempts, class: "internal" },
    ],
    dedupeKey: `portrait.succeeded:${c.jobId}`,
  });
  return "succeeded";
}

/** Claim and run up to `max` jobs; one that throws unexpectedly is left for the stale-job sweep. */
export async function runJobs(max: number): Promise<{ claimed: number; succeeded: number }> {
  let claimed = 0;
  let succeeded = 0;
  for (let i = 0; i < max; i++) {
    const c = await claimJob();
    if (!c) break;
    claimed += 1;
    try {
      if ((await processJob(c)) === "succeeded") succeeded += 1;
    } catch (e) {
      warn("mediaday: job left for the stale sweep", {
        job: c.jobId,
        error: e instanceof Error ? e.name : "unknown",
      });
    }
  }
  return { claimed, succeeded };
}
