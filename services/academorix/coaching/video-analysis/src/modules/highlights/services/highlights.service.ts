import { randomBytes } from "node:crypto";

import {
  checkHighlightResult,
  highlightDeliverable,
  HighlightJobSpecV1,
  highlightPeople,
  highlightRetentionUntil,
  planHighlightClips,
} from "@academorix/domain";
import { newPublicId, toPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { APIError } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { ai, competitions as competition, config, files, notifications, safety } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs } from "#lib/synthetic-auth";
import {
  coachedFixture,
  consentedAthletes,
  familyAthletes,
  fixtureCoachedBy,
  onCoachPath,
  runnerChoice,
  NOT_FOUND,
  type CoachedFixture,
} from "../../match_analysis/services/access.service";
import {
  recordAudit,
  recordSystemAudit,
} from "../../video_analysis/functions/audit-publish.function";
import {
  VideoEventRow,
  VideoJobRow,
  VideoMatchRow,
  VideoTrackIdentityRow,
  type VideoMatch,
} from "../../../database/entities/entities";
import { highlightApprovals } from "./highlight-cache.service";
import {
  HighlightClipRow,
  HighlightPersonRow,
  HighlightReelRow,
  type HighlightClip,
  type HighlightReel,
} from "../functions/highlight-entities.function";
import { clipRunnerFor } from "./highlight-runner.service";
import type {
  FixtureHighlightsWire,
  HighlightCutWire,
  HighlightReelWire,
  HighlightStoryCandidateWire,
} from "../../video_analysis/functions/highlight-wire.function";
import { getOrm } from "../../../database/orm";
import { matchResultFacts } from "../../match_analysis/services/pipeline.service";
import { placeOf } from "../../video_analysis/functions/processed-in-reads.function";
import { farthestProcessedIn } from "../../video_analysis/functions/processing-place.function";
import {
  choiceGates,
  CLOUDRUN,
  cloudRunRunnerOfRow,
  isCloudRunRunner,
} from "../../match_analysis/functions/runner-choice.function";
import { isSampleResult } from "../../sample/functions/sample-result.function";

/*
 * Player highlight reels (AI scope wave 2, `video.highlights`, off everywhere). The rules:
 *
 * 1. Cut only after the coach approved the match analysis, only while the raw video is kept, only
 *    for a player of our side a coach confirmed AND with a current video consent
 *    (`safety.videoConsents`: the guardian's `video` + `video_analysis`; an adult's own
 *    `video_analysis`). The clip step gets clip windows and the tracks to keep — never an athlete
 *    id or a name — and blurs everyone else (the other team, the referee, unconfirmed tracks,
 *    people it matched to no track, moments without boxes). A result that left anyone visible
 *    who was not kept is refused whole (`checkHighlightResult`).
 * 2. A coach of the team approves each reel with a single-use token bound to them, the reel and its
 *    version (`highlight-cache.ts`); the status moves only from `pending_approval`.
 * 3. A family sees only their own child's approved reel (an adult athlete their own), and only
 *    while the child and every player left visible still consent; the reel is signed for five
 *    minutes through platform/files' owner route, never the generic download.
 * 4. A consent withdrawal (of the featured player or of anyone left visible) deletes the reel and
 *    its files (the stylised-avatar withdrawal pattern). An approved reel is kept until the season
 *    ends (the competition's end date; a year without one), then deleted.
 * 5. The notification says only that a reel is ready: no child's name, no detail.
 */

export const HIGHLIGHTS_FLAG = "video.highlights";
const LIVE = ["cutting", "pending_approval", "approved"] as const;
const PURPOSES = ["highlight_clip", "highlight_reel"] as const;
const APPROVAL_MS = 15 * 60_000;
/** Rejected / failed rows (no files left) are kept this long for the coach's history. */
const DECIDED_ROW_MS = 30 * 86_400_000;
const SYSTEM = "Player highlights";

type Caller = AuthData & { tenantID: string };
type Em = EntityManager;

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

/** Off: not_found (the feature does not exist for this academy). */
export async function requireHighlightsOn(a: Caller): Promise<void> {
  const on = (await config.capabilityFlag({ key: "video.highlights" }, { authData: a })).on;
  if (!on) throw APIError.notFound(NOT_FOUND);
}

export async function highlightsOn(a: Caller): Promise<boolean> {
  return (await config.capabilityFlag({ key: "video.highlights" }, { authData: a })).on;
}

const inTenant = async <T>(tenantId: string, fn: (em: Em) => Promise<T>) =>
  withTenant(await getOrm(), { tenantID: tenantId }, fn);

// --- views ------------------------------------------------------------------------------------

async function reelWire(
  em: Em,
  r: HighlightReel,
  m: VideoMatch,
  firstName: string,
): Promise<HighlightReelWire> {
  const clips = await em.find(HighlightClipRow, { reelId: r.id }, { orderBy: { ord: "asc" } });
  const people = await em.count(HighlightPersonRow, { reelId: r.id, role: "visible" });
  // Sample when the clip step was the demo engine or its moments came from a sample analysis.
  const analysis = await matchResultFacts(em, m.id);
  const sample = isSampleResult(r.runner) || analysis.sample;
  // Where it was processed: the succeeded analysis its moments came from and the succeeded cut
  // that made its clips; a step abroad is disclosed even when the other ran in Doha.
  const cut = await placeOf(em, "highlights", r, { by: "match", matchId: m.id });
  return {
    id: r.id,
    matchId: r.matchId,
    fixtureId: m.fixtureId,
    sportKey: m.sportKey,
    startsAt: m.startsAt.toISOString(),
    athleteId: r.athleteId,
    firstName,
    status: r.status,
    clipCount: r.clipCount,
    durationMs: r.durationMs,
    blurredTracks: r.blurredTracks,
    othersVisible: people,
    createdAt: r.createdAt.toISOString(),
    decidedAt: iso(r.decidedAt),
    retentionUntil: iso(r.retentionUntil),
    clips: clips.map((c: HighlightClip) => ({
      id: c.id,
      ord: c.ord,
      kind: c.kind,
      eventTMs: c.eventTMs,
      startMs: c.startMs,
      endMs: c.endMs,
      blurredTracks: c.blurredTracks,
      untrackedBlurred: c.untrackedBlurred,
      wholeBlurs: c.wholeBlurs,
    })),
    sample,
    processedIn: farthestProcessedIn([analysis.processedIn, cut]),
  };
}

const firstOf = (name: string) => name.split(" ")[0] ?? name;

// --- files --------------------------------------------------------------------------------------

/** Remove every clip and the reel file a reel owns (safe to repeat). */
async function removeReelFiles(reelId: string, authData: AuthData): Promise<void> {
  for (const purpose of PURPOSES)
    await files.removeOwnedFiles({ ownerId: reelId, purpose }, { authData });
}

// --- cutting ------------------------------------------------------------------------------------

/**
 * Cut the reels of an approved match: one per confirmed, video-consented player of our side with
 * at least one confident moment, unless a live reel of theirs exists. Rows first (`cutting`),
 * then the clip step, the result check, GPU metering, the files, and a consent re-check (consent
 * may have changed while the step ran). Returns what happened.
 */
export async function cutReels(
  a: Caller,
  matchId: string,
  fixture: CoachedFixture,
): Promise<HighlightCutWire> {
  const choice = await runnerChoice(a, "highlights");
  const runner = clipRunnerFor(choice.value, choiceGates(choice));
  // On the CPU job the worker finds every person's box by re-running the match's own analysis,
  // which it can do only for a match analysed on the CPU job: anything else is refused here,
  // before any row exists.
  // The same holds on the GPU job: the match must have been analysed on the GPU job.
  const cpuAnalysis = isCloudRunRunner(runner.name)
    ? await cpuAnalysisSpec(a.tenantID, matchId, runner.name)
    : null;
  if (isCloudRunRunner(runner.name) && !cpuAnalysis)
    throw APIError.failedPrecondition(
      runner.name === CLOUDRUN
        ? "Highlights on the CPU job need the match analysed on the CPU job first"
        : "Highlights on the GPU job need the match analysed on the GPU job first",
    );
  const prep = await inTenant(a.tenantID, async (em) => ({
    m: await em.findOneOrFail(VideoMatchRow, { id: matchId as never }),
    ids: await em.find(VideoTrackIdentityRow, { matchId: matchId as never }),
    events: await em.find(
      VideoEventRow,
      { matchId: matchId as never, removedAt: null },
      { orderBy: { tMs: "asc" } },
    ),
    live: await em.find(HighlightReelRow, {
      matchId: matchId as never,
      status: { $in: [...LIVE] },
    }),
  }));
  const m = prep.m;
  // The caller's coached fixture must be this match's (the endpoints checked it; keep it so).
  if (fixture.teamId !== m.teamId || fixture.fixtureId !== m.fixtureId)
    throw APIError.notFound(NOT_FOUND);
  if (m.status !== "approved")
    throw APIError.failedPrecondition("Review and share the analysis before cutting highlights");
  if (m.videoState !== "stored" || !m.objectKey)
    throw APIError.failedPrecondition(
      "The raw video is no longer kept (30 days after upload), so no clips can be cut",
    );
  const linked = prep.ids
    .filter((t) => t.athleteId && t.teamSide === m.teamSide && t.role !== "referee")
    .map((t) => ({ trackId: t.trackId, athleteId: t.athleteId as string }));
  const consented = await consentedAthletes(
    a,
    linked.map((t) => t.athleteId),
  );
  const already = new Set(prep.live.map((r) => r.athleteId as string));
  const events = prep.events.map((e) => ({
    kind: e.kind,
    tMs: e.tMs,
    trackId: e.trackId ?? null,
    confidence: e.confidence,
  }));
  let withoutMoments = 0;
  const plans: {
    athleteId: string;
    trackId: string;
    keep: string[];
    visible: string[];
    clips: ReturnType<typeof planHighlightClips>;
  }[] = [];
  for (const t of linked) {
    if (already.has(t.athleteId)) continue;
    const people = highlightPeople({ featuredAthleteId: t.athleteId, linked, consented });
    if (!people.deliverable) continue;
    const clips = planHighlightClips(events, t.trackId, m.durationS ?? 0);
    if (!clips.length) {
      withoutMoments++;
      continue;
    }
    plans.push({
      athleteId: t.athleteId,
      trackId: t.trackId,
      keep: people.keepTrackIds,
      visible: people.visibleAthleteIds,
      clips,
    });
  }
  if (!plans.length) return { matchId, created: 0, cutting: 0, withoutMoments, failed: 0 };

  const created = await inTenant(a.tenantID, async (em) => {
    const now = new Date();
    const out: { reelId: string; plan: (typeof plans)[number]; clipIds: string[] }[] = [];
    for (const p of plans) {
      const reel = em.create(HighlightReelRow, {
        id: newPublicId("highlightReel"),
        tenantId: a.tenantID as never,
        matchId: matchId as never,
        athleteId: p.athleteId as never,
        trackId: p.trackId,
        status: "cutting",
        runner: runner.name,
        reelFileId: null,
        clipCount: p.clips.length,
        durationMs: 0,
        blurredTracks: 0,
        version: 1,
        errorCode: null,
        createdBy: a.userID as never,
        createdAt: now,
        decidedBy: null,
        decidedAt: null,
        retentionUntil: null,
      });
      // No ORM relation between the rows: the reel is written first, its clips and people after.
      await em.flush();
      const clipIds = p.clips.map((c, i) => {
        const row = em.create(HighlightClipRow, {
          id: newPublicId("highlightClip"),
          tenantId: a.tenantID as never,
          reelId: reel.id,
          ord: i + 1,
          kind: c.kind,
          eventTMs: c.eventTMs,
          startMs: c.startMs,
          endMs: c.endMs,
          fileId: null,
          blurredTracks: 0,
          untrackedBlurred: 0,
          wholeBlurs: 0,
        });
        return row.id as string;
      });
      for (const id of p.visible)
        em.create(HighlightPersonRow, {
          id: newPublicId("highlightPerson"),
          tenantId: a.tenantID as never,
          reelId: reel.id,
          athleteId: id as never,
          role: id === p.athleteId ? "featured" : "visible",
        });
      out.push({ reelId: reel.id, plan: p, clipIds });
    }
    await em.flush();
    return out;
  });
  const reelIds = created.map((c) => c.reelId);

  const spec = HighlightJobSpecV1.parse({
    schemaVersion: 1,
    jobId: reelIds[0]!,
    objectKey: m.objectKey,
    blur: { mode: "box", padRatio: 0.15, wholePictureWithoutBoxes: true },
    reels: created.map((c) => ({
      reelId: c.reelId,
      featuredTrackId: c.plan.trackId,
      keepTrackIds: c.plan.keep,
      clips: c.plan.clips.map((x, i) => ({
        clipId: c.clipIds[i]!,
        kind: x.kind,
        startMs: x.startMs,
        endMs: x.endMs,
      })),
    })),
  });

  let outcome: Awaited<ReturnType<typeof runner.run>>;
  try {
    outcome = await runner.run(spec, {
      trackIds: prep.ids.map((t) => t.trackId),
      ...(cpuAnalysis
        ? {
            job: {
              a,
              kind: "highlights" as const,
              ownerId: reelIds[0]!,
              matchId,
              footageS: m.durationS ?? null,
              analysis: cpuAnalysis,
              expectTracks: expectedTracks(prep.ids),
            },
          }
        : {}),
    });
  } catch (e) {
    await failReels(a.tenantID, reelIds, "runner_failed");
    throw e;
  }
  if ("submitted" in outcome) {
    // The Doha CPU job cuts them: the reels stay `cutting` until its result is loaded
    // (`loadCloudRunCut`), or fail with the job.
    await recordAudit(a, a.tenantID, {
      action: "video_highlight.cut",
      scopePath: a.grantedPaths[0] ?? "",
      target: { type: "video_highlight", id: matchId, label: "highlight reels" },
      changes: [
        { field: "reels", after: 0, class: "internal" },
        { field: "cutting", after: reelIds.length, class: "internal" },
        { field: "runner", after: runner.name, class: "internal" },
      ],
    });
    return { matchId, created: 0, cutting: reelIds.length, withoutMoments, failed: 0 };
  }
  const bytesOf = outcome.files;
  return finishCut(a, matchId, spec, outcome.result, runner.name, withoutMoments, (x) => {
    const bytes = bytesOf.get(x.id);
    if (!bytes?.length) throw APIError.internal("clip step left no file");
    return files
      .storeGenerated(
        {
          purpose: x.purpose,
          ownerId: x.reelId,
          name: x.fileName,
          mime: "video/mp4",
          base64: bytes.toString("base64"),
        },
        { authData: a },
      )
      .then((f) => f.file.id);
  });
}

/** One clip or reel file of a cut to store in its slot (bytes from the fake, or a job's output). */
export interface ClipFileToStore {
  purpose: (typeof PURPOSES)[number];
  reelId: string;
  /** The clip's or the reel's id (the clip step's file is named by it). */
  id: string;
  fileName: string;
}
type StoreClipFile = (x: ClipFileToStore) => Promise<string>;

/** The tracks the analysis found, which a re-run on the CPU job must find again (in metres). */
const expectedTracks = (ids: readonly { trackId: string; avgXM: number; avgYM: number }[]) =>
  ids.map((t) => ({ trackId: t.trackId, avgXM: t.avgXM, avgYM: t.avgYM }));

/**
 * The analysis spec a highlight cut on a Cloud Run job re-runs to find every person's box: the spec
 * of the match's own run that made its tracks, when that run was on the same job (`runnerName`: the
 * CPU job, or the GPU job; the same worker, weights and rate give the same tracks; the worker
 * refuses a re-run whose tracks differ). Null for a match analysed by anything else: its tracks
 * can't be found again, so it is refused.
 */
async function cpuAnalysisSpec(tenantId: string, matchId: string, runnerName: string) {
  const run = await inTenant(tenantId, (em) =>
    em.findOne(
      VideoJobRow,
      { matchId: matchId as never, kind: "match", status: "succeeded" },
      { orderBy: { createdAt: "desc" } },
    ),
  );
  return run?.runner === runnerName && run.workerSpec ? run.workerSpec : null;
}

/**
 * Store a cut's result: refused whole when it left anyone visible who was not kept (or broke the
 * contract); GPU seconds metered as credits for the fake and the GPU runner (a CPU job is metered
 * on its own job row in footage minutes and CPU seconds); each reel still `cutting` gets its files
 * and waits for the coach; consent re-checked (it may have changed while the clip step ran).
 */
async function finishCut(
  a: Caller,
  matchId: string,
  spec: HighlightJobSpecV1,
  raw: unknown,
  runnerName: string,
  withoutMoments: number,
  store: StoreClipFile,
): Promise<HighlightCutWire> {
  const reelIds = spec.reels.map((r) => r.reelId);
  const checked = checkHighlightResult(spec, raw);
  if (!checked.ok) {
    // Fail closed: nothing of a result that left someone visible (or broke the contract) is kept.
    warn("highlights: clip step result refused", { job: spec.jobId, error: checked.error });
    await failReels(a.tenantID, reelIds, "invalid_result");
    await recordAudit(a, a.tenantID, {
      action: "video_highlight.refused",
      scopePath: a.grantedPaths[0] ?? "",
      target: { type: "video_highlight", id: matchId, label: "highlight reels" },
      changes: [{ field: "reels", after: reelIds.length, class: "internal" }],
    });
    return {
      matchId,
      created: 0,
      cutting: 0,
      withoutMoments,
      failed: reelIds.length,
      refused: true,
    };
  }
  if (!isCloudRunRunner(runnerName))
    try {
      await ai.meterExternal(
        {
          capability: "video.highlights",
          provider: runnerName === "fake" ? "gpu-fake" : "gpu-batch",
          refId: spec.jobId,
          gpuSeconds: checked.result.gpuSeconds,
        },
        { authData: a },
      );
    } catch (e) {
      await failReels(a.tenantID, reelIds, "not_metered");
      throw e;
    }

  // A re-load (the poll after a lost answer) skips reels already stored.
  const open = new Set(
    (
      await inTenant(a.tenantID, (em) =>
        em.find(HighlightReelRow, { id: { $in: reelIds as never[] }, status: "cutting" }),
      )
    ).map((r) => r.id as string),
  );
  let failed = 0;
  let stored = 0;
  for (const res of checked.result.reels) {
    if (!open.has(res.reelId)) continue;
    try {
      const clipFiles = new Map<string, string>();
      for (const [i, clip] of res.clips.entries())
        clipFiles.set(
          clip.clipId,
          await store({
            purpose: "highlight_clip",
            reelId: res.reelId,
            id: clip.clipId,
            fileName: `clip-${i + 1}.mp4`,
          }),
        );
      const reelFile = await store({
        purpose: "highlight_reel",
        reelId: res.reelId,
        id: res.reelId,
        fileName: "highlights.mp4",
      });
      await inTenant(a.tenantID, async (em) => {
        const reel = await em.findOneOrFail(HighlightReelRow, { id: res.reelId as never });
        let blurred = 0;
        for (const clip of res.clips) {
          const row = await em.findOneOrFail(HighlightClipRow, { id: clip.clipId as never });
          row.fileId = clipFiles.get(clip.clipId)! as never;
          row.blurredTracks = clip.blurredTrackIds.length;
          row.untrackedBlurred = clip.untrackedBlurred;
          row.wholeBlurs = clip.wholePictureBlurs;
          blurred += clip.blurredTrackIds.length + clip.untrackedBlurred;
        }
        reel.reelFileId = reelFile as never;
        reel.durationMs = res.durationMs;
        reel.blurredTracks = blurred;
        reel.status = "pending_approval";
        reel.version += 1;
        await em.flush();
      });
      stored++;
    } catch (e) {
      warn("highlights: storing a reel failed", {
        reel: res.reelId,
        error: e instanceof APIError ? e.code : "error",
      });
      await removeReelFiles(res.reelId, a).catch(() => undefined);
      await failReels(a.tenantID, [res.reelId], "store_failed");
      failed++;
    }
  }

  // Consent may have changed while the clip step ran: anyone visible without it now → withdrawn.
  const everyone = [
    ...new Set(
      (
        await inTenant(a.tenantID, (em) =>
          em.find(HighlightPersonRow, { reelId: { $in: reelIds as never[] } }),
        )
      ).map((p) => p.athleteId as string),
    ),
  ];
  const still = await consentedAthletes(a, everyone);
  for (const id of everyone) if (!still.has(id)) await withdrawForAthlete(a.tenantID, id);

  await recordAudit(a, a.tenantID, {
    action: "video_highlight.cut",
    scopePath: a.grantedPaths[0] ?? "",
    target: { type: "video_highlight", id: matchId, label: "highlight reels" },
    changes: [
      { field: "reels", after: stored, class: "internal" },
      { field: "failed", after: failed, class: "internal" },
      { field: "runner", after: runnerName, class: "internal" },
    ],
  });
  return { matchId, created: stored, cutting: 0, withoutMoments, failed };
}

/**
 * A highlight cut the Doha CPU job finished (kind-loaders.ts), as the person who started it: the
 * worker's clips are copied from the job's outputs into their slots. Returns a refusal code
 * (the job and its reels then fail) or null once stored.
 */
export async function loadCloudRunCut(
  a: Caller,
  job: {
    id: string;
    matchId?: string | null;
    runner?: string | null;
    workerSpec?: Record<string, unknown> | null;
    /** The attempt that wrote the clips (the Doha outputs are kept per attempt). */
    attempts?: number;
  },
  result: Record<string, unknown>,
): Promise<string | null> {
  const parsed = HighlightJobSpecV1.safeParse(job.workerSpec?.cut);
  if (!parsed.success || !job.matchId) return "invalid_result";
  const runnerName = cloudRunRunnerOfRow(job.runner);
  const out = await finishCut(a, job.matchId, parsed.data, result, runnerName, 0, (x) =>
    files
      .storeVideoJobOutput(
        {
          jobId: job.id,
          name: `${x.id}.mp4`,
          purpose: x.purpose,
          ownerId: x.reelId,
          fileName: x.fileName,
          ...(job.attempts ? { attempt: job.attempts } : {}),
        },
        { authData: a },
      )
      .then((f) => f.file.id),
  );
  return out.refused ? "invalid_result" : null;
}

/** The CPU job failed, timed out or was cancelled: its reels still `cutting` fail with it. */
export async function failCloudRunCut(
  tenantId: string,
  job: { workerSpec?: Record<string, unknown> | null },
  code: string,
): Promise<void> {
  const parsed = HighlightJobSpecV1.safeParse(job.workerSpec?.cut);
  if (!parsed.success) return;
  await failReels(
    tenantId,
    parsed.data.reels.map((r) => r.reelId),
    code,
    { onlyCutting: true },
  );
}

async function failReels(
  tenantId: string,
  reelIds: readonly string[],
  code: string,
  opts: { onlyCutting?: boolean } = {},
) {
  if (!reelIds.length) return;
  await inTenant(tenantId, async (em) => {
    const rows = await em.find(HighlightReelRow, {
      id: { $in: reelIds as never[] },
      ...(opts.onlyCutting ? { status: "cutting" } : {}),
    });
    if (!rows.length) return;
    const ids = rows.map((r) => r.id);
    for (const r of rows) {
      r.status = "failed";
      r.errorCode = code;
      r.reelFileId = null;
      r.version += 1;
    }
    await em.nativeUpdate(HighlightClipRow, { reelId: { $in: ids as never[] } }, { fileId: null });
    await em.flush();
  });
}

// --- coach: queue, review, approve, reject ------------------------------------------------------

/** A reel the caller coaches (the coach of its match's fixture team), else not_found. */
export async function coachedReel(a: Caller, reelId: string) {
  const found = await reelWithMatch(a, reelId);
  const fixture = await coachedFixture(a, found.m.fixtureId);
  if (fixture.teamId !== found.m.teamId) throw APIError.notFound(NOT_FOUND);
  return { ...found, fixture };
}

/** The reel and its match in the caller's tenant, else not_found (no access decided here). */
async function reelWithMatch(a: Caller, reelId: string) {
  if (!reelId?.startsWith("vhr_")) throw APIError.notFound(NOT_FOUND);
  const found = await inTenant(a.tenantID, async (em) => {
    const r = await em.findOne(HighlightReelRow, { id: reelId as never });
    if (!r) return null;
    const m = await em.findOne(VideoMatchRow, { id: r.matchId as never });
    return m ? { r, m } : null;
  });
  if (!found) throw APIError.notFound(NOT_FOUND);
  return found;
}

const rosterName = (fixture: CoachedFixture, athleteId: string) =>
  firstOf(fixture.roster.find((x) => x.athleteId === athleteId)?.name ?? "");

/** Reels waiting for the caller's approval: pending reels of the teams they coach. */
export async function coachQueue(a: Caller): Promise<HighlightReelWire[]> {
  const rows = await inTenant(a.tenantID, async (em) => {
    const reels = await em.find(
      HighlightReelRow,
      { status: "pending_approval" },
      { orderBy: { createdAt: "asc" }, limit: 200 },
    );
    const matches = reels.length
      ? await em.find(VideoMatchRow, { id: { $in: reels.map((r) => r.matchId) as never[] } })
      : [];
    return { reels, matches: new Map(matches.map((x) => [x.id as string, x])) };
  });
  const fixtures = new Map<string, CoachedFixture | null>();
  const out: HighlightReelWire[] = [];
  for (const r of rows.reels) {
    const m = rows.matches.get(r.matchId as string);
    if (!m) continue;
    if (!fixtures.has(m.fixtureId))
      fixtures.set(m.fixtureId, await coachedFixture(a, m.fixtureId).catch(() => null));
    const f = fixtures.get(m.fixtureId);
    if (!f || f.teamId !== m.teamId) continue;
    out.push(await inTenant(a.tenantID, (em) => reelWire(em, r, m, rosterName(f, r.athleteId))));
  }
  return out;
}

/** The coach's review of one reel, with a fresh single-use approval token while it waits. */
export async function reviewReel(a: Caller, reelId: string) {
  const { r, m, fixture } = await coachedReel(a, reelId);
  const reel = await inTenant(a.tenantID, (em) =>
    reelWire(em, r, m, rosterName(fixture, r.athleteId)),
  );
  if (r.status !== "pending_approval")
    return { reel, approvalToken: null, approvalExpiresAt: null };
  const token = randomBytes(18).toString("base64url");
  const expiresAt = Date.now() + APPROVAL_MS;
  await highlightApprovals.set(
    { tenant: a.tenantID, user: a.userID, token },
    { reelId: r.id, version: r.version, expiresAt },
  );
  return { reel, approvalToken: token, approvalExpiresAt: new Date(expiresAt).toISOString() };
}

/** Take the approval token once, for exactly this coach, reel and version (else false). */
async function consumeApproval(a: Caller, token: string, reelId: string, version: number) {
  if (!token || typeof token !== "string" || token.length > 64) return false;
  const key = { tenant: a.tenantID, user: a.userID, token };
  const taken = await highlightApprovals.getAndDelete(key).catch(() => undefined);
  return (
    !!taken && taken.reelId === reelId && taken.version === version && taken.expiresAt >= Date.now()
  );
}

/**
 * Approve a reel for the family. Only with the single-use token from the coach's own review of
 * this version; consent of the featured player and everyone visible re-checked now; the status
 * moves only from `pending_approval` (a conditional update, so a race approves once).
 */
export async function approveReel(a: Caller, reelId: string, token: string) {
  const { r, m, fixture } = await coachedReel(a, reelId);
  if (r.status !== "pending_approval")
    throw APIError.failedPrecondition("This reel isn't waiting for approval");
  if (!(await consumeApproval(a, token, r.id, r.version)))
    throw APIError.failedPrecondition(
      "This approval was already used or has expired: open the reel again to approve it",
    );
  const people = await inTenant(a.tenantID, (em) =>
    em.find(HighlightPersonRow, { reelId: r.id as never }),
  );
  const consented = await consentedAthletes(
    a,
    people.map((p) => p.athleteId as string),
  );
  if (
    !highlightDeliverable(
      people.map((p) => ({ athleteId: p.athleteId as string })),
      r.athleteId,
      consented,
    )
  ) {
    for (const p of people)
      if (!consented.has(p.athleteId as string)) await withdrawForAthlete(a.tenantID, p.athleteId);
    throw APIError.failedPrecondition(
      "A player in this reel no longer has video consent: the reel was deleted",
    );
  }
  const season = await seasonEnd(a, m.fixtureId);
  const retention = highlightRetentionUntil(m.startsAt, season);
  const now = new Date();
  const moved = await inTenant(a.tenantID, (em) =>
    em.nativeUpdate(
      HighlightReelRow,
      { id: r.id as never, status: "pending_approval", version: r.version },
      {
        status: "approved",
        decidedBy: a.userID as never,
        decidedAt: now,
        retentionUntil: retention,
        version: r.version + 1,
      },
    ),
  );
  if (moved !== 1) throw APIError.failedPrecondition("This reel isn't waiting for approval");
  await recordAudit(a, a.tenantID, {
    action: "video_highlight.approved",
    scopePath: a.grantedPaths[0] ?? "",
    target: { type: "video_highlight", id: r.id, label: "highlight reel", athleteId: r.athleteId },
    changes: [
      { field: "clips", after: r.clipCount, class: "internal" },
      { field: "retentionUntil", after: retention.toISOString(), class: "internal" },
    ],
  });
  await notifyFamily(a, r.id, r.athleteId, m.fixtureId);
  const fresh = await inTenant(a.tenantID, async (em) =>
    reelWire(
      em,
      await em.findOneOrFail(HighlightReelRow, { id: r.id as never }),
      m,
      rosterName(fixture, r.athleteId),
    ),
  );
  return fresh;
}

/** Not for the family: the reel's files go, the row stays as `rejected` for the coach's history. */
export async function rejectReel(a: Caller, reelId: string) {
  const { r, m, fixture } = await coachedReel(a, reelId);
  if (r.status !== "pending_approval")
    throw APIError.failedPrecondition("This reel isn't waiting for approval");
  await removeReelFiles(r.id, a);
  await inTenant(a.tenantID, async (em) => {
    await em.nativeUpdate(HighlightClipRow, { reelId: r.id as never }, { fileId: null });
    await em.nativeUpdate(
      HighlightReelRow,
      { id: r.id as never, status: "pending_approval" },
      {
        status: "rejected",
        reelFileId: null,
        decidedBy: a.userID as never,
        decidedAt: new Date(),
        version: r.version + 1,
      },
    );
  });
  await recordAudit(a, a.tenantID, {
    action: "video_highlight.rejected",
    scopePath: a.grantedPaths[0] ?? "",
    target: { type: "video_highlight", id: r.id, label: "highlight reel", athleteId: r.athleteId },
  });
  return inTenant(a.tenantID, async (em) =>
    reelWire(
      em,
      await em.findOneOrFail(HighlightReelRow, { id: r.id as never }),
      m,
      rosterName(fixture, r.athleteId),
    ),
  );
}

/** The competition's season end (its end date), when the fixture names one. */
async function seasonEnd(a: Caller, fixtureId: string): Promise<string | null> {
  try {
    const f = await competition.fixture({ id: fixtureId }, { authData: a });
    const c = await competition.competition({ id: f.competitionId }, { authData: a });
    return c.competition.endsOn ?? null;
  } catch {
    return null;
  }
}

/** "A new highlight reel is ready": the guardians (an adult athlete themself). No name, no detail. */
async function notifyFamily(a: Caller, reelId: string, athleteId: string, fixtureId: string) {
  try {
    const ctx = await safety.careContext({ athleteIds: [athleteId] }, { authData: a });
    const x = ctx.athletes.find((y) => y.id === athleteId);
    if (!x) return;
    const to = new Set(x.guardianUserIds);
    if (x.age >= 18 && x.athleteUserId) to.add(x.athleteUserId);
    if (!to.size) return;
    await notifications.emitIntents(
      {
        intents: [...to].map((userId) => ({
          category: "progress",
          kind: "highlight_reel_ready",
          dedupeKey: `highlight-reel:${reelId}:${userId}`,
          recipientUserId: userId,
          athleteId,
          title: HIGHLIGHT_NOTIFICATION.title,
          body: HIGHLIGHT_NOTIFICATION.body,
          channels: ["in_app", "push"],
          data: { reelId, fixtureId },
        })),
      },
      { authData: a },
    );
  } catch (e) {
    // The reel is approved either way; the family finds it under the match.
    warn("highlights: family notification failed", {
      reel: reelId,
      error: e instanceof APIError ? e.code : "error",
    });
  }
}

/** The notification copy: no child's name (theirs or another's) and nothing from the reel. */
export const HIGHLIGHT_NOTIFICATION = {
  title: "A new highlight reel is ready",
  body: "Your coach shared match highlights. Open the match to watch them.",
} as const;

// --- families and coaches: reads ----------------------------------------------------------------

type Visible = { r: HighlightReel; m: VideoMatch; firstName: string };

/**
 * The approved reels of a fixture the caller may watch: the coach of the team every reel of it;
 * a guardian their own children's; an adult athlete their own. Each only while the featured
 * player and everyone left visible still consent.
 */
export async function visibleReels(a: Caller, fixtureId: string): Promise<Visible[]> {
  const coach = await coachedFixture(a, fixtureId).catch(() => null);
  const family = coach ? null : await familyAthletes(a);
  const rows = await inTenant(a.tenantID, async (em) => {
    const matches = await em.find(VideoMatchRow, { fixtureId: fixtureId as never });
    const ours = coach ? matches.filter((x) => x.teamId === coach.teamId) : matches;
    if (!ours.length) return [];
    const reels = await em.find(
      HighlightReelRow,
      {
        matchId: { $in: ours.map((x) => x.id) as never[] },
        status: "approved",
        ...(family ? { athleteId: { $in: [...family.keys()] as never[] } } : {}),
      },
      { orderBy: { createdAt: "asc" } },
    );
    const people = reels.length
      ? await em.find(HighlightPersonRow, { reelId: { $in: reels.map((r) => r.id) as never[] } })
      : [];
    return reels.map((r) => ({
      r,
      m: ours.find((x) => x.id === r.matchId)!,
      people: people
        .filter((p) => p.reelId === r.id)
        .map((p) => ({ athleteId: p.athleteId as string })),
    }));
  });
  if (!rows.length) return [];
  const consented = await consentedAthletes(
    a,
    rows.flatMap((x) => x.people.map((p) => p.athleteId)),
  );
  return rows
    .filter((x) => highlightDeliverable(x.people, x.r.athleteId, consented))
    .map((x) => ({
      r: x.r,
      m: x.m,
      firstName: coach ? rosterName(coach, x.r.athleteId) : (family!.get(x.r.athleteId) ?? ""),
    }));
}

export async function fixtureHighlights(
  a: Caller,
  fixtureId: string,
): Promise<FixtureHighlightsWire> {
  const visible = await visibleReels(a, fixtureId);
  const reels = await inTenant(a.tenantID, (em) =>
    Promise.all(visible.map((v) => reelWire(em, v.r, v.m, v.firstName))),
  );
  return { fixtureId, reels };
}

/**
 * A five-minute signed link to the reel, through one of two explicit paths (`playPath`): the
 * family path (their own child's approved, still-consented reel) or the coach path (the team's
 * coach, for a reel waiting for approval or approved). Anyone else (an other family included)
 * gets not_found.
 */
export async function playReel(
  a: Caller,
  reelId: string,
): Promise<{ url: string; expiresAt: string }> {
  const { r, m } = await reelWithMatch(a, reelId);
  const fileId = r.reelFileId;
  if (!fileId) throw APIError.notFound(NOT_FOUND);
  if (!(await playPath(a, r, m))) throw APIError.notFound(NOT_FOUND);
  try {
    return await files.ownedFileUrl(
      { fileId, ownerId: r.id, purpose: "highlight_reel" },
      { authData: a },
    );
  } catch (e) {
    if ((e as { code?: string }).code === "failed_precondition")
      throw APIError.failedPrecondition("The reel is still being prepared: try again in a minute");
    throw e;
  }
}

/**
 * Which path admits the caller to play this reel; null when neither does. Chosen in the open,
 * with no refusal swallowed:
 *
 * - "family" (own): the featured player is the caller's own child, or the caller themself as an
 *   adult athlete (`familyAthletes`), the reel is approved, and the featured player and everyone
 *   left visible still consent. No staff permission: the subject is the caller's own.
 * - "coach": the caller holds the coach key as staff (`onCoachPath`) and competition, asked as the
 *   caller, answers that they coach the reel's team (`fixtureCoachedBy`; its refusal is not_found
 *   and ends the request); the reel is waiting for approval or approved. An owner's or admin's view
 *   follows the academy's video policy and is logged there.
 *
 * The family path is tried first, so a coach of another team who is the featured child's guardian
 * still watches their own child's approved reel.
 */
async function playPath(
  a: Caller,
  r: HighlightReel,
  m: VideoMatch,
): Promise<"family" | "coach" | null> {
  if (await familyMayPlay(a, r)) return "family";
  if (!onCoachPath(a)) return null;
  const fixture = await fixtureCoachedBy(a, m.fixtureId);
  if (fixture.teamId !== m.teamId) return null;
  return r.status === "pending_approval" || r.status === "approved" ? "coach" : null;
}

/** The family path of `playPath`: their own child's approved reel, everyone in it consenting. */
async function familyMayPlay(a: Caller, r: HighlightReel): Promise<boolean> {
  if (r.status !== "approved") return false;
  const family = await familyAthletes(a);
  if (!family.has(r.athleteId)) return false;
  const people = await inTenant(a.tenantID, (em) => em.find(HighlightPersonRow, { reelId: r.id }));
  const visible = people.map((p) => ({ athleteId: String(p.athleteId) }));
  const consented = await consentedAthletes(
    a,
    visible.map((p) => p.athleteId),
  );
  return highlightDeliverable(visible, r.athleteId, consented);
}

/** The stories contract: approved reels of a fixture the caller coaches (ids, no names). */
export async function storyCandidates(
  a: Caller,
  fixtureId: string,
): Promise<HighlightStoryCandidateWire[]> {
  const coach = await coachedFixture(a, fixtureId);
  const visible = await visibleReels(a, coach.fixtureId);
  return inTenant(a.tenantID, async (em) => {
    const out: HighlightStoryCandidateWire[] = [];
    for (const v of visible) {
      const people = await em.find(HighlightPersonRow, { reelId: v.r.id as never });
      const clips = await em.find(HighlightClipRow, { reelId: v.r.id as never });
      out.push({
        reelId: v.r.id,
        fixtureId: v.m.fixtureId,
        matchId: v.m.id,
        featuredAthleteId: v.r.athleteId,
        visibleAthleteIds: people.map((p) => p.athleteId as string).sort(),
        kinds: [...new Set(clips.map((c) => c.kind))].sort(),
        durationMs: v.r.durationMs,
        approvedAt: (v.r.decidedAt ?? v.r.createdAt).toISOString(),
      });
    }
    return out;
  });
}

// --- withdrawal, match deletion, retention ------------------------------------------------------

/**
 * A video consent ended (the featured player's or anyone left visible): every reel they are in is
 * deleted with its files (purge first, then the rows, so a failure part-way is retried on
 * redelivery). Returns how many reels went.
 */
export async function withdrawForAthlete(tenantId: string, athleteId: string): Promise<number> {
  const reelIds = await inTenant(tenantId, async (em) => {
    const people = await em.find(HighlightPersonRow, { athleteId: athleteId as never });
    const featured = await em.find(HighlightReelRow, { athleteId: athleteId as never });
    return [
      ...new Set([
        ...people.map((p) => p.reelId as string),
        ...featured.map((r) => r.id as string),
      ]),
    ];
  });
  if (!reelIds.length) return 0;
  const system = authAs({ tenantID: tenantId, name: SYSTEM });
  for (const id of reelIds) await removeReelFiles(id, system);
  await inTenant(tenantId, (em) =>
    em.nativeDelete(HighlightReelRow, { id: { $in: reelIds as never[] } }),
  );
  await recordSystemAudit(tenantId, "video-analysis", {
    action: "video_highlight.consent_withdrawn",
    scopePath: "",
    target: { type: "video_highlight", id: athleteId, label: "highlight reels", athleteId },
    changes: [{ field: "reels", after: reelIds.length, class: "internal" }],
    dedupeKey: `highlight-withdraw:${tenantId}:${athleteId}:${reelIds.sort().join(",")}`,
  });
  return reelIds.length;
}

/** A match analysis is deleted: its reels' files go first (the rows follow by cascade). */
export async function removeMatchHighlights(a: Caller, matchId: string): Promise<void> {
  const reels = await inTenant(a.tenantID, (em) =>
    em.find(HighlightReelRow, { matchId: matchId as never }),
  );
  for (const r of reels) await removeReelFiles(r.id, a);
}

async function knownTenants(): Promise<string[]> {
  const orm = await getOrm();
  const rows = await orm.em
    .fork()
    .getConnection()
    .execute<{ tenant_id: string }[]>("SELECT tenant_id::text AS tenant_id FROM known_tenants");
  return rows.map((r) => toPublicId("tenant", r.tenant_id));
}

/**
 * Daily: approved reels past their season end are deleted with their files; rejected / failed
 * rows (no files) after 30 days; a reel stuck cutting for a day is cleaned up.
 */
export async function runHighlightRetention(now: Date = new Date()): Promise<{ deleted: number }> {
  let deleted = 0;
  for (const tenantId of await knownTenants())
    try {
      const due = await inTenant(tenantId, async (em) => [
        ...(await em.find(HighlightReelRow, { status: "approved", retentionUntil: { $lte: now } })),
        ...(await em.find(HighlightReelRow, {
          status: { $in: ["rejected", "failed", "cutting"] },
          createdAt: { $lte: new Date(now.getTime() - DECIDED_ROW_MS) },
        })),
        ...(await em.find(HighlightReelRow, {
          status: "cutting",
          createdAt: { $lte: new Date(now.getTime() - 86_400_000) },
        })),
      ]);
      const ids = [...new Set(due.map((r) => r.id as string))];
      if (!ids.length) continue;
      const system = authAs({ tenantID: tenantId, name: SYSTEM });
      for (const id of ids) await removeReelFiles(id, system);
      await inTenant(tenantId, (em) =>
        em.nativeDelete(HighlightReelRow, { id: { $in: ids as never[] } }),
      );
      await recordSystemAudit(tenantId, "video-analysis", {
        action: "video_highlight.retention_deleted",
        scopePath: "",
        target: { type: "video_highlight", id: tenantId, label: "highlight reels" },
        changes: [{ field: "reels", after: ids.length, class: "internal" }],
        dedupeKey: `highlight-retention:${tenantId}:${now.toISOString().slice(0, 10)}`,
      });
      deleted += ids.length;
    } catch (e) {
      warn("highlights retention failed for a tenant", {
        tenant: tenantId,
        error: e instanceof Error ? e.name : "unknown",
      });
    }
  return { deleted };
}

/** After `approveMatch`: cut reels when the academy has highlights on (never fails the approval). */
export async function afterMatchApproved(a: Caller, matchId: string, fixture: CoachedFixture) {
  if (!(await highlightsOn(a))) return;
  try {
    await cutReels(a, matchId, fixture);
  } catch (e) {
    warn("highlights: cutting after approval failed", {
      match: matchId,
      error: e instanceof APIError ? e.code : "error",
    });
  }
}
