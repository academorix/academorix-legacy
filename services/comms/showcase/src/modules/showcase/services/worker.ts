import { newPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import {
  SHOWCASE_JOB_MAX_ATTEMPTS,
  isRetryableShowcaseFailure,
  isShowcaseCollageLayout,
  isShowcaseFormat,
  isShowcaseLanguage,
  isShowcaseVideoFormat,
  showcaseAthleteRefusals,
  type ShowcaseFailure,
} from "@academorix/domain";
import { LockMode } from "@mikro-orm/core";
import { warn } from "encore.dev/log";

import { recordSystemAudit } from "../functions/audit-publish";
import { ACTOR, moduleOnFor, systemAuth } from "../functions/authz";
import { namedIn } from "../functions/checks";
import {
  OutputRow,
  OutputSourceRow,
  PieceRow,
  RenderJobRow,
  type RenderJobEntity,
} from "../../../database/entities/entities";
import { pid } from "../functions/ids";
import { familyListing, notify, pictureBytes, removeOutputFiles, storeOutput } from "./media";
import { renderSettings } from "./month";
import { getOrm } from "../../../database/orm";
import { rendererFor, type RenderedFile } from "../functions/renderer";
import { readRoster } from "./roster";
import { noticeBlocks } from "../functions/rules";

/*
 * The render worker. `claimJob` takes ONE queued job across academies in a database function
 * (`showcase_claim_job`, migration 1: `FOR UPDATE SKIP LOCKED`, at most `showcase.render.concurrency`
 * rendering per academy, tenant id and job id only). `processJob` then works inside that academy's
 * own RLS context:
 *
 *   1. the module must still be on;
 *   2. everything is checked again (requirement 3.2): every picture still listed by the media
 *      library (a staff photo only once its staff member acknowledged the photo notice, ACA-683),
 *      every athlete's consent for this format, the words name-free. Anything failing
 *      fails the job for good with a closed word, nothing rendered, nothing counted;
 *   3. the pictures' derived copies are read through files for this call only;
 *   4. the renderer makes the files in memory (no scratch on disk, nothing sent outside);
 *   5. each file is stored as a private `showcase_output`, and the output rows record every
 *      picture and athlete they carry (`showcase_output_sources`) in the same transaction that
 *      settles the job as done and counts it.
 * A renderer error is retried (at most twice) after a short wait; a refusal never is.
 */

export interface Claimed {
  tenantId: string;
  jobId: string;
}

export async function claimJob(perTenant: number): Promise<Claimed | null> {
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<{ out_tenant: string; out_job: string }[]>(
      `SELECT out_tenant, out_job FROM showcase_claim_job(?::int)`,
      [perTenant],
    ),
  );
  const r = rows[0];
  if (!r) return null;
  return {
    tenantId: toPublicId("tenant", r.out_tenant),
    jobId: toPublicId("showcaseJob", r.out_job),
  };
}

export type Outcome = "done" | "failed" | "retry" | "skipped";

/** Settle a failed attempt: back to the queue while a retry is worth it, else failed for good. */
async function settleFailure(
  c: Claimed,
  attempts: number,
  failure: ShowcaseFailure,
): Promise<Outcome> {
  const to =
    isRetryableShowcaseFailure(failure) && attempts < SHOWCASE_JOB_MAX_ATTEMPTS
      ? "queued"
      : "failed";
  const done = await withTenant(await getOrm(), { tenantID: c.tenantId }, async (em) => {
    const row = await em.findOne(
      RenderJobRow,
      { id: pid("showcaseJob", c.jobId) },
      { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true },
    );
    if (!row || row.state !== "rendering" || row.attempts !== attempts) return null;
    const now = new Date();
    row.state = to;
    row.failure = failure;
    row.updatedAt = now;
    row.version += 1;
    if (to === "queued") row.retryAfter = new Date(now.getTime() + attempts * 60_000);
    else row.finishedAt = now;
    await em.flush();
    return row;
  });
  if (!done) return "skipped";
  if (to === "failed") {
    await recordSystemAudit(c.tenantId, ACTOR, {
      action: "showcase_render.failed",
      scopePath: "",
      target: { type: "showcase_job", id: c.jobId, label: done.format },
      changes: [
        { field: "failure", after: failure, class: "internal" },
        { field: "attempts", after: attempts, class: "internal" },
      ],
      dedupeKey: `showcase_render.failed:${c.jobId}:${attempts}`,
    });
    if (done.requestedBy)
      await notify(
        "showcase_render_failed",
        [done.requestedBy],
        done.pieceId,
        `${c.jobId}:${attempts}`,
        { authData: systemAuth(c.tenantId) },
      );
  }
  return to === "failed" ? "failed" : "retry";
}

/** Step 2: the job may still be rendered. Answers the closed word when it may not. */
async function recheck(job: RenderJobEntity, tenantId: string): Promise<ShowcaseFailure | null> {
  const as = { authData: systemAuth(tenantId) };
  const fileIds = job.spec.sources.map((s) => s.fileId);
  const [{ listed, noticePending }, roster] = await Promise.all([
    familyListing(fileIds, as),
    readRoster(as),
  ]);
  // A staff photo whose staff member has not acknowledged the photo notice line (ACA-683
  // promotion #8b): the job was queued by a stale client or before a new notice version. It fails
  // for good, like a consent that changed; nothing is rendered or counted.
  if (noticeBlocks(fileIds, noticePending)) return "consent_changed";
  if (!listed || !fileIds.every((id) => listed.has(id))) return "source_missing";
  const video = isShowcaseFormat(job.format) && isShowcaseVideoFormat(job.format);
  if (!roster.ok) return "consent_changed";
  for (const athleteId of job.spec.athleteIds)
    if (
      showcaseAthleteRefusals(roster.facts.get(athleteId), { video, destination: "community" })
        .length > 0
    )
      return "consent_changed";
  if (job.spec.athleteIds.length === 0 && !job.spec.noAthletesConfirmed) return "consent_changed";
  if (namedIn(job.spec.words, roster) > 0) return "name_in_text";
  return null;
}

/** Run one claimed job end to end. Never throws for a renderer or file problem. */
export async function processJob(c: Claimed): Promise<Outcome> {
  const orm = await getOrm();
  const job = await withTenant(orm, { tenantID: c.tenantId }, (em) =>
    em.findOne(RenderJobRow, { id: pid("showcaseJob", c.jobId) }),
  );
  if (!job || job.state !== "rendering") return "skipped";
  const attempts = job.attempts;
  if (!(await moduleOnFor(c.tenantId))) {
    // Switched off meanwhile: it waits (never counted) until the module is on again or cancelled.
    await withTenant(orm, { tenantID: c.tenantId }, async (em) => {
      const row = await em.findOne(RenderJobRow, { id: job.id });
      if (!row || row.state !== "rendering") return;
      row.state = "queued";
      row.attempts = Math.max(0, row.attempts - 1);
      row.retryAfter = new Date(Date.now() + 15 * 60_000);
      row.updatedAt = new Date();
      row.version += 1;
      await em.flush();
    });
    return "skipped";
  }
  const refused = await recheck(job, c.tenantId);
  if (refused) return settleFailure(c, attempts, refused);
  const format = isShowcaseFormat(job.format) ? job.format : null;
  const language = isShowcaseLanguage(job.language) ? job.language : null;
  const renderer = format ? rendererFor(format) : null;
  if (!format || !language || !renderer) return settleFailure(c, attempts, "output_rejected");
  const as = { authData: systemAuth(c.tenantId) };
  let files: RenderedFile[];
  try {
    const pictures: Buffer[] = [];
    for (const s of job.spec.sources) pictures.push(await pictureBytes(s.fileId, as));
    files = await renderer.render({
      format,
      language,
      layout: job.spec.layout && isShowcaseCollageLayout(job.spec.layout) ? job.spec.layout : null,
      words: job.spec.words,
      pictures,
    });
  } catch (e) {
    warn("showcase: a render failed", { error: e instanceof Error ? e.name : "unknown" });
    return settleFailure(c, attempts, "renderer_failed");
  }
  if (files.length === 0) return settleFailure(c, attempts, "output_rejected");
  // Store each file, then record the outputs and settle the job in one transaction.
  const stored: { outputId: string; fileId: string; slide: number; size: number; mime: string }[] =
    [];
  try {
    for (const f of files) {
      const outputId = newPublicId("showcaseOutput");
      const fileId = await storeOutput(outputId, format, f, as);
      stored.push({ outputId, fileId, slide: f.slide, size: f.bytes.length, mime: f.mime });
    }
  } catch (e) {
    warn("showcase: an output could not be stored", {
      error: e instanceof Error ? e.name : "unknown",
    });
    for (const s of stored) await removeOutputFiles(s.outputId, as).catch(() => undefined);
    return settleFailure(c, attempts, "renderer_failed");
  }
  const settled = await withTenant(orm, { tenantID: c.tenantId }, async (em) => {
    const row = await em.findOne(
      RenderJobRow,
      { id: job.id },
      { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true },
    );
    // Cancelled or taken down while it rendered: nothing is kept.
    if (!row || row.state !== "rendering" || row.attempts !== attempts) return null;
    const piece = await em.findOne(PieceRow, { id: row.pieceId });
    const now = new Date();
    for (const s of stored) {
      const o = em.create(OutputRow, {
        id: pid("showcaseOutput", s.outputId),
        tenantId: pid("tenant", c.tenantId),
        pieceId: piece ? piece.id : null,
        jobId: row.id,
        format,
        language,
        slide: s.slide,
        fileId: pid("file", s.fileId),
        mime: s.mime,
        sizeBytes: s.size,
        state: "ready",
        athleteCount: row.spec.athleteIds.length,
        noAthletesConfirmed: row.spec.noAthletesConfirmed && row.spec.athleteIds.length === 0,
        destination: null,
        publishedAt: null,
        publishedBy: null,
        communityPostId: null,
        takedownReason: null,
        takenDownAt: null,
        createdAt: now,
        updatedAt: now,
        version: 1,
      });
      for (const src of row.spec.sources)
        em.create(OutputSourceRow, {
          id: newPublicId("showcaseOutputSource"),
          tenantId: pid("tenant", c.tenantId),
          outputId: o.id,
          kind: "file",
          refId: src.fileId,
        });
      for (const athleteId of row.spec.athleteIds)
        em.create(OutputSourceRow, {
          id: newPublicId("showcaseOutputSource"),
          tenantId: pid("tenant", c.tenantId),
          outputId: o.id,
          kind: "athlete",
          refId: athleteId,
        });
    }
    row.state = "done";
    row.counted = true;
    row.renderer = renderer.name;
    row.failure = null;
    row.finishedAt = now;
    row.updatedAt = now;
    row.version += 1;
    await em.flush();
    return row;
  });
  if (!settled) {
    for (const s of stored) await removeOutputFiles(s.outputId, as).catch(() => undefined);
    return "skipped";
  }
  if (settled.requestedBy)
    await notify("showcase_render_ready", [settled.requestedBy], settled.pieceId, c.jobId, as);
  return "done";
}

/** One cron run: claim and process up to `batch` jobs. Counts only. */
export async function runJobs(batch: number): Promise<{ claimed: number; done: number }> {
  const { concurrency } = await renderSettings();
  let claimed = 0;
  let done = 0;
  for (let i = 0; i < batch; i++) {
    const c = await claimJob(concurrency);
    if (!c) break;
    claimed += 1;
    if ((await processJob(c)) === "done") done += 1;
  }
  return { claimed, done };
}
