// Academorix file contract:
// Purpose: the server's answer to "where was this video analysed?" — `processedIn` on every analysis read of every kind ("eu" | "us" when the shown result was processed abroad; null when it was processed in Doha, by the demo engine, or there is no result), from the SUCCEEDED job whose result the read shows: its runner and the region its Cloud Run execution ran in.
// Boundary: pure functions over job rows (runner, status, external id, kind, owner and stored spec); no Encore, no database, no network. The apps only draw the answer ("Analysed on secure servers in the EU"); they never work it out from a runner name (AGENTS.md rule 5).
// Runtime: encore service (video-analysis), also plain node for tests
// Governing contract: apps/academorix/help/src/internal/adr/0073-video-analysis-cpu-doha.md (Addendum: EU GPU processing)

import { executionRegion, GPU_REGIONS } from "../../cloudrun/functions/cloudrun-client.function";
import { clipFileIds, type VideoJobKind } from "../../kind/functions/kind-jobs-rules.function";
import { isCloudRunRunner } from "../../match_analysis/functions/runner-choice.function";

/*
 * The owner's EU GPU decision (27 Nov 2026, FIG-88): GPU processing in the EU (with a US fallback) is
 * allowed and ALWAYS disclosed; the stored video stays in Doha. So every read that returns analysis
 * output says whether it was processed outside Doha:
 *
 *   "eu"    the GPU Cloud Run job in europe-west4 (runner "cloudrun-gpu")
 *   "us"    the GPU fallback job in us-central1 (runner "cloudrun-gpu", `video.gpu.usFallback` on)
 *   null    nothing to disclose: the CPU Cloud Run job in me-central1 (runner "cloudrun"; stored and
 *           processed in Doha), the demo engine (the fake), the developer machine ("rfdetr", never
 *           deployed), the superseded batch seam, or no run yet
 *
 * The wire type keeps "doha" as a value for older clients; this module never answers it.
 *
 * The GPU place comes from the execution's own name (`projects/…/locations/<region>/jobs/…`), which
 * Cloud Run gave back when the job started, so a fallback run says "us" even though the flag asked
 * for the EU. A GPU run whose execution name is missing or in an unknown region answers null rather
 * than guess.
 *
 * Only a result that is shown is disclosed: the place comes from the newest job that SUCCEEDED for
 * the record a read shows (a retry replaces every result), never from a job that is queued, running
 * or failed, so a GPU run in progress or one that failed says nothing (`resultProcessedIn`). Every
 * GPU-capable kind carries it: a match (and its identities, events, moments and family summary), a
 * highlight reel, a skills attempt and board, and a trial day's session, trialist and clips.
 */

export const PROCESSED_IN = ["doha", "eu", "us"] as const;
export type ProcessedIn = (typeof PROCESSED_IN)[number];

/** Where a job's result was processed, from its runner and its execution name. */
export function processedIn(
  runner: string | null | undefined,
  externalId: string | null | undefined,
): ProcessedIn | null {
  // Only the GPU job can run outside Doha; the CPU job (validated to me-central1 at load) never does.
  if ((runner ?? "").trim() !== "cloudrun-gpu") return null;
  const region = executionRegion(externalId);
  if (region === GPU_REGIONS.eu) return "eu";
  if (region === GPU_REGIONS.us) return "us";
  return null;
}

/** A job row as the reads see it (`video_jobs`). */
export interface PlacedJob {
  status: string;
  createdAt: Date;
  runner: string | null | undefined;
  externalId: string | null | undefined;
}

/**
 * Where the result a read shows was processed: from the newest job that succeeded only. A queued,
 * running or failed job made nothing that is shown, so with no succeeded job the answer is null,
 * even on the GPU job. `jobs` may come in any order.
 */
export function resultProcessedIn(jobs: readonly PlacedJob[]): ProcessedIn | null {
  let shown: PlacedJob | null = null;
  for (const j of jobs)
    if (j.status === "succeeded" && (!shown || j.createdAt.getTime() > shown.createdAt.getTime()))
      shown = j;
  return shown ? processedIn(shown.runner, shown.externalId) : null;
}

const FARTHEST: Record<ProcessedIn, number> = { doha: 1, eu: 2, us: 3 };

/**
 * One place for a result made by more than one job (a highlight reel: the match analysis its moments
 * came from and the cut; a trialist: the session's analysis and their clips): the place of any job
 * that ran outside Doha (the US before the EU), so a step abroad is never hidden behind a Doha one;
 * null when every step ran in Doha or none ran anywhere real.
 */
export function farthestProcessedIn(places: readonly (ProcessedIn | null)[]): ProcessedIn | null {
  let out: ProcessedIn | null = null;
  for (const p of places) if (p && (!out || FARTHEST[p] > FARTHEST[out])) out = p;
  return out;
}

/** A kind job row (highlights, skills, trial analysis or clips) as the reads see it. */
export interface PlacedKindJob extends PlacedJob {
  kind: VideoJobKind;
  ownerId: string | null | undefined;
  workerSpec: unknown;
}

/**
 * The records a kind job made results for: the record it works for (`ownerId`: the skills attempt,
 * the trial session, the first reel or assessment) and every reel or assessment its stored spec names
 * (a clip job cuts several at once; `clipFileIds`, from our row, never from the worker).
 */
export function jobRecords(job: Pick<PlacedKindJob, "kind" | "ownerId" | "workerSpec">): string[] {
  return [...new Set([job.ownerId ?? "", ...clipFileIds(job.kind, job.workerSpec)])].filter(
    (id) => id !== "",
  );
}

/**
 * Where one record's result was processed: the newest succeeded job of the record (`jobRecords`).
 * A record the demo engine made (its own runner is not a Cloud Run runner) answers null whatever
 * jobs exist, and so does a record with no succeeded job yet.
 */
export function recordProcessedIn(
  jobs: readonly PlacedKindJob[],
  record: { id: string; runner: string | null | undefined },
): ProcessedIn | null {
  if (!isCloudRunRunner(record.runner)) return null;
  return resultProcessedIn(jobs.filter((j) => jobRecords(j).includes(record.id)));
}
