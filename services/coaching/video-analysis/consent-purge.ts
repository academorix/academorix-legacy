// Academorix file contract:
// Purpose: a video consent withdrawal reaches every derived copy at once (ACA-2506 pilot blocker): every face-blurred copy and job output in derived/ that can show the athlete is removed now, never on the bucket's 2-day lifecycle, and every open job that can show them is cancelled (matches and skills attempts).
// Boundary: tenant and athlete from the consent event our own subscribers receive, never from a worker or a client; ids and counts only, never a name, a frame or an object key.
// Runtime: encore service (video-analysis)
// Governing contract: docs/adr/0073-video-analysis-cpu-doha.md (Addendum: phase B), docs/runbooks/vision-pilot.md

import { cancelOpenJobs, clearJobOutputsNow } from "./batch-runner";
import { REMOTE_RUNNERS } from "./batch-plan";
import { purgeBlursOf } from "./blur";
import { VideoBlurRow } from "./blur-entities";
import {
  jobRecordsShow,
  WITHDRAWAL_LOOKBACK_MS,
  type ConsentPurgeCounts,
} from "./consent-purge-rules";
import { VideoJobRow, VideoTrackIdentityRow } from "./entities";
import { inTenant } from "./pipeline";

/*
 * Order matters (consent-purge-rules.ts says which matches):
 *  1. the blurs of each match go first (copies removed, rows deleted): a GPU job held on one can
 *     never be released after this, the poll fails it `blur_unavailable`;
 *  2. every open remote job of the match (its analysis, its blur job, a highlight cut, a held GPU
 *     job) is cancelled with its own runtime and failed `cancelled`: its outputs go with it;
 *  3. every settled job of the match whose outputs the sweep has not confirmed gone yet is
 *     cleared now (the sweep would wait 20 minutes for a late upload).
 * Run before the tracks are unlinked: a linked or suggested track is one of the ways a match is
 * known to show the athlete.
 */

const OPEN = ["queued", "running"];

/** The matches whose footage can show the athlete (newest 31 days of jobs; any linked track). */
async function matchesShowing(tenantId: string, athleteId: string, now: Date): Promise<string[]> {
  const since = new Date(now.getTime() - WITHDRAWAL_LOOKBACK_MS);
  return inTenant(tenantId, async (em) => {
    const tracks = await em.find(VideoTrackIdentityRow, {
      $or: [{ athleteId }, { suggestedAthleteId: athleteId }],
    });
    const jobs = await em.find(VideoJobRow, { kind: "match", createdAt: { $gte: since } });
    const ids = new Set<string>(tracks.map((t) => String(t.matchId)));
    for (const j of jobs) if (j.matchId && jobRecordsShow(j, athleteId)) ids.add(String(j.matchId));
    return [...ids].sort();
  });
}

/**
 * Every derived copy and open job of the matches that can show the athlete: blurs removed, open
 * jobs cancelled, settled jobs' leftover outputs cleared. Idempotent: a redelivery finds nothing.
 */
export async function purgeMatchesShowing(
  tenantId: string,
  athleteId: string,
  now = new Date(),
): Promise<ConsentPurgeCounts> {
  const out: ConsentPurgeCounts = {
    matchIds: [],
    jobsCancelled: 0,
    blursRemoved: 0,
    outputsRemoved: 0,
  };
  for (const matchId of await matchesShowing(tenantId, athleteId, now)) {
    const blursRemoved = await purgeBlursOf(tenantId, matchId);
    const jobs = await inTenant(tenantId, (em) =>
      em.find(VideoJobRow, { matchId, runner: { $in: [...REMOTE_RUNNERS] } }),
    );
    const ids = jobs.map((j) => j.id);
    const jobsCancelled = await cancelOpenJobs(
      tenantId,
      jobs.filter((j) => OPEN.includes(j.status)).map((j) => j.id),
      "Academorix: consent withdrawn",
    );
    const outputsRemoved = await clearJobOutputsNow(tenantId, ids, now);
    if (blursRemoved || jobsCancelled || outputsRemoved) out.matchIds.push(matchId);
    out.blursRemoved += blursRemoved;
    out.jobsCancelled += jobsCancelled;
    out.outputsRemoved += outputsRemoved;
  }
  return out;
}

/**
 * A skills withdrawal: the open jobs of these attempts (their scoring job, the blur job of each of
 * their blurs) are cancelled and settled jobs' leftover outputs cleared, before the attempts and
 * their blurs are deleted. Returns the counts (the caller removes the blurs and clips).
 */
export async function stopSkillJobsOf(
  tenantId: string,
  attemptIds: readonly string[],
  now = new Date(),
): Promise<{ jobsCancelled: number; outputsRemoved: number }> {
  if (!attemptIds.length) return { jobsCancelled: 0, outputsRemoved: 0 };
  const jobs = await inTenant(tenantId, async (em) => {
    const blurs = await em.find(VideoBlurRow, { ownerId: { $in: [...attemptIds] } });
    const blurIds = blurs.map((b) => String(b.id));
    return em.find(VideoJobRow, {
      runner: { $in: [...REMOTE_RUNNERS] },
      $or: [
        { kind: "skills", ownerId: { $in: [...attemptIds] } },
        { kind: "blur", ownerId: { $in: blurIds } },
      ],
    });
  });
  const jobsCancelled = await cancelOpenJobs(
    tenantId,
    jobs.filter((j) => OPEN.includes(j.status)).map((j) => j.id),
    "Academorix: consent withdrawn",
  );
  const outputsRemoved = await clearJobOutputsNow(
    tenantId,
    jobs.map((j) => j.id),
    now,
  );
  return { jobsCancelled, outputsRemoved };
}
