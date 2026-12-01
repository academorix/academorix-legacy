// Academorix file contract:
// Purpose: reads the succeeded `video_jobs` rows behind the records a read shows (highlight reels, skills attempts, trial sessions and assessments) and answers each record's `processedIn` (processing-place.ts), so every analysis read of every kind says where it was processed.
// Boundary: one query per call inside the caller's tenant transaction; no job is read for a record the demo engine made; the place itself is the pure `recordProcessedIn`.
// Runtime: encore service (video-analysis)
// Governing contract: apps/academorix/help/src/internal/adr/0073-video-analysis-cpu-doha.md (Addendum: EU GPU processing)

import type { EntityManager } from "@mikro-orm/postgresql";

import { VideoJobRow } from "../../../database/entities/entities";
import type { VideoJobKind } from "../../kind/functions/kind-jobs-rules.function";
import {
  recordProcessedIn,
  type PlacedKindJob,
  type ProcessedIn,
} from "./processing-place.function";
import { isCloudRunRunner } from "../../match_analysis/functions/runner-choice.function";

type Em = EntityManager;

/** A record whose result a read shows, and the runner its row says made it. */
export interface PlacedRecord {
  id: string;
  runner: string | null | undefined;
}

/**
 * Which jobs can hold a record: the job works for it (`ownerId`: a skills attempt, a trial session),
 * the clip jobs of one match (a highlight cut names its reels in its spec), or the clip jobs since a
 * time (a trial day's cut names its assessments in its spec; the session's creation bounds it).
 */
export type JobScope =
  | { by: "owner" }
  | { by: "match"; matchId: string }
  | { by: "since"; since: Date };

/**
 * Where each record's result was processed (`processedIn` on its reads): the newest SUCCEEDED job of
 * `kind` that made it, never a queued, running or failed one. Records the demo engine made, or that
 * have no result yet, answer null; when none ran on Cloud Run nothing is read.
 */
export async function placesOf(
  em: Em,
  kind: Exclude<VideoJobKind, "match">,
  records: readonly PlacedRecord[],
  scope: JobScope,
): Promise<Map<string, ProcessedIn | null>> {
  const out = new Map<string, ProcessedIn | null>(records.map((r) => [r.id, null]));
  const cloud = records.filter((r) => isCloudRunRunner(r.runner));
  if (!cloud.length) return out;
  const rows =
    scope.by === "owner"
      ? await em.find(VideoJobRow, {
          kind,
          status: "succeeded",
          ownerId: { $in: cloud.map((r) => r.id) },
        })
      : scope.by === "match"
        ? await em.find(VideoJobRow, {
            kind,
            status: "succeeded",
            matchId: scope.matchId as never,
          })
        : await em.find(VideoJobRow, {
            kind,
            status: "succeeded",
            createdAt: { $gte: scope.since },
          });
  const jobs: PlacedKindJob[] = rows.map((j) => ({
    kind: j.kind,
    status: j.status,
    createdAt: j.createdAt,
    runner: j.runner,
    externalId: j.externalId,
    ownerId: j.ownerId,
    workerSpec: j.workerSpec,
  }));
  for (const r of cloud) out.set(r.id, recordProcessedIn(jobs, r));
  return out;
}

/** One record's place (see `placesOf`). */
export async function placeOf(
  em: Em,
  kind: Exclude<VideoJobKind, "match">,
  record: PlacedRecord,
  scope: JobScope,
): Promise<ProcessedIn | null> {
  return (await placesOf(em, kind, [record], scope)).get(record.id) ?? null;
}
