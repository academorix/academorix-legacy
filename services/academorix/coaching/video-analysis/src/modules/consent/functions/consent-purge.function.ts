// Academorix file contract:
// Purpose: a video consent withdrawal reaches every derived copy at once (ACA-2506 pilot blocker): every face-blurred copy and job output in derived/ that can show the athlete is removed now, never on the bucket's 2-day lifecycle, and every open job that can show them is cancelled (matches, trial sessions and skills attempts).
// Boundary: tenant and athlete (or trialist) from the consent event our own subscribers receive, never from a worker or a client; ids and counts only, never a name, a frame or an object key.
// Runtime: encore service (video-analysis)
// Governing contract: apps/academorix/help/src/internal/adr/0073-video-analysis-cpu-doha.md (Addendum: phase B), apps/academorix/help/src/internal/runbooks/vision-pilot.md

import { player_development as development } from "~encore/clients";

import {
  cancelOpenJobs,
  clearJobOutputsNow,
} from "../../match_analysis/services/batch-runner.service";
import { REMOTE_RUNNERS } from "../../match_analysis/functions/batch-plan.function";
import { purgeBlursOf } from "../../blur/services/blur.service";
import { VideoBlurRow } from "../../blur/functions/blur-entities.function";
import {
  jobRecordsShow,
  squadShows,
  WITHDRAWAL_LOOKBACK_MS,
  type ConsentPurgeCounts,
  type TeamSpan,
  type TrialPurgeCounts,
} from "./consent-purge-rules.function";
import {
  VideoJobRow,
  VideoMatchRow,
  VideoTrackIdentityRow,
  type VideoJob,
} from "../../../database/entities/entities";
import { trialSessionOf } from "../../kind/services/kind-input.service";
import type { VideoJobKind } from "../../kind/functions/kind-jobs-rules.function";
import { inTenant } from "../../match_analysis/services/pipeline.service";
import {
  TrialAssessmentRow,
  TrialVideoSessionRow,
  TrialVideoTrackRow,
} from "../../trial_day/functions/trial-entities.function";

/*
 * Order matters (consent-purge-rules.ts says which matches and sessions):
 *  1. the blurs of each match (or trial session) go first (copies removed, rows deleted): a GPU job
 *     held on one can never be released after this, the poll fails it `blur_unavailable`;
 *  2. every open remote job of the match or session (its analysis, its blur job, a highlight or
 *     clip cut, a held GPU job) is cancelled with its own runtime and failed `cancelled`: its
 *     outputs go with it;
 *  3. every settled job of it whose outputs the sweep has not confirmed gone yet is cleared now;
 *     a job settled less than 20 minutes ago (one step 2 just cancelled) is left unconfirmed, so
 *     the sweep removes a late upload into its prefix once its last PUT link has expired.
 * Run before the tracks are unlinked: a linked or suggested track is one of the ways a match is
 * known to show the athlete.
 */

const OPEN = ["queued", "running"];
const NOTE = "Academorix: consent withdrawn";

/** What one owner's purge removed. */
interface OwnerPurge {
  blursRemoved: number;
  jobsCancelled: number;
  outputsRemoved: number;
}

/**
 * One owner (a match or a trial session): its blurs removed, these jobs of it cancelled if open,
 * their leftover outputs cleared. `outputsRemoved` counts each job whose outputs this purge took:
 * the blur jobs of the blurs it removed, the jobs it cancelled and the settled jobs it cleared.
 */
async function purgeOwner(
  tenantId: string,
  ownerId: string,
  jobs: readonly VideoJob[],
  now: Date,
): Promise<OwnerPurge> {
  const blurJobs = (await inTenant(tenantId, (em) => em.find(VideoBlurRow, { ownerId }))).flatMap(
    (b) => (b.jobId ? [String(b.jobId)] : []),
  );
  const blursRemoved = await purgeBlursOf(tenantId, ownerId);
  const cancelled = await cancelOpenJobs(
    tenantId,
    jobs.filter((j) => OPEN.includes(j.status)).map((j) => j.id),
    NOTE,
  );
  const cleared = await clearJobOutputsNow(
    tenantId,
    jobs.map((j) => j.id),
    now,
  );
  return {
    blursRemoved,
    jobsCancelled: cancelled.length,
    outputsRemoved: new Set([...blurJobs, ...cancelled, ...cleared]).size,
  };
}

/** The athlete's placements on teams (development's read model of people's enrolments). */
async function placementsOf(tenantId: string, athleteId: string): Promise<TeamSpan[]> {
  const r = await development.videoPurgePlacements({ tenantId, athleteId });
  return r.placements;
}

/**
 * The matches whose footage can show the athlete: any linked or suggested track, and, among the
 * matches with a job in the last 31 days, those whose jobs recorded them or whose team's squad
 * held them on the match day.
 */
async function matchesShowing(tenantId: string, athleteId: string, now: Date): Promise<string[]> {
  const since = new Date(now.getTime() - WITHDRAWAL_LOOKBACK_MS);
  const spans = await placementsOf(tenantId, athleteId);
  return inTenant(tenantId, async (em) => {
    const tracks = await em.find(VideoTrackIdentityRow, {
      $or: [{ athleteId }, { suggestedAthleteId: athleteId }],
    });
    const jobs = await em.find(VideoJobRow, { kind: "match", createdAt: { $gte: since } });
    const ids = new Set<string>(tracks.map((t) => String(t.matchId)));
    for (const j of jobs) if (j.matchId && jobRecordsShow(j, athleteId)) ids.add(String(j.matchId));
    const recent = [...new Set(jobs.flatMap((j) => (j.matchId ? [String(j.matchId)] : [])))].filter(
      (id) => !ids.has(id),
    );
    if (spans.length && recent.length)
      for (const m of await em.find(VideoMatchRow, { id: { $in: recent } }))
        if (squadShows({ teamId: String(m.teamId), startsAt: m.startsAt }, spans))
          ids.add(String(m.id));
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
    const jobs = await inTenant(tenantId, (em) =>
      em.find(VideoJobRow, { matchId, runner: { $in: [...REMOTE_RUNNERS] } }),
    );
    const done = await purgeOwner(tenantId, matchId, jobs, now);
    if (done.blursRemoved || done.jobsCancelled || done.outputsRemoved) out.matchIds.push(matchId);
    out.blursRemoved += done.blursRemoved;
    out.jobsCancelled += done.jobsCancelled;
    out.outputsRemoved += done.outputsRemoved;
  }
  return out;
}

const TRIAL_KINDS: readonly VideoJobKind[] = ["trial_analysis", "trial_clips"];

/**
 * The trial sessions whose footage can show the trialist: a track linked to them, an assessment of
 * theirs, a job (last 31 days) whose consent snapshot lists them, and every session of the trial
 * slot the withdrawal names.
 */
async function trialSessionsShowing(
  tenantId: string,
  candidateId: string,
  slotId: string | null,
  now: Date,
): Promise<string[]> {
  const since = new Date(now.getTime() - WITHDRAWAL_LOOKBACK_MS);
  return inTenant(tenantId, async (em) => {
    const tracks = await em.find(TrialVideoTrackRow, { candidateId });
    const assessments = await em.find(TrialAssessmentRow, { candidateId });
    const slotSessions = slotId ? await em.find(TrialVideoSessionRow, { slotId }) : [];
    const jobs = await em.find(VideoJobRow, {
      kind: { $in: [...TRIAL_KINDS] },
      createdAt: { $gte: since },
    });
    const ids = new Set<string>([
      ...tracks.map((t) => String(t.sessionId)),
      ...assessments.map((x) => String(x.sessionId)),
      ...slotSessions.map((s) => String(s.id)),
    ]);
    for (const j of jobs) if (jobRecordsShow(j, candidateId)) ids.add(trialSessionOf(j));
    ids.delete("");
    return [...ids].sort();
  });
}

/**
 * A trialist's video consent refused or withdrawn: every face-blurred copy (blur owner `vts_`) of
 * each trial session that can show them is removed now, the session's open trial analysis, clip
 * and blur jobs are cancelled and their leftover outputs cleared, with the same order and rules as
 * a match. Idempotent: a redelivery finds nothing. The caller audits the counts.
 */
export async function purgeTrialSessionsShowing(
  tenantId: string,
  candidateId: string,
  slotId: string | null,
  now = new Date(),
): Promise<TrialPurgeCounts> {
  const out: TrialPurgeCounts = {
    sessionIds: [],
    jobsCancelled: 0,
    blursRemoved: 0,
    outputsRemoved: 0,
  };
  for (const sessionId of await trialSessionsShowing(tenantId, candidateId, slotId, now)) {
    const jobs = await inTenant(tenantId, async (em) => {
      const blurIds = (await em.find(VideoBlurRow, { ownerId: sessionId })).map((b) =>
        String(b.id),
      );
      const remote = await em.find(VideoJobRow, {
        runner: { $in: [...REMOTE_RUNNERS] },
        $or: [{ kind: { $in: [...TRIAL_KINDS] } }, { kind: "blur", ownerId: { $in: blurIds } }],
      });
      return remote.filter((j) => j.kind === "blur" || trialSessionOf(j) === sessionId);
    });
    const done = await purgeOwner(tenantId, sessionId, jobs, now);
    if (done.blursRemoved || done.jobsCancelled || done.outputsRemoved)
      out.sessionIds.push(sessionId);
    out.blursRemoved += done.blursRemoved;
    out.jobsCancelled += done.jobsCancelled;
    out.outputsRemoved += done.outputsRemoved;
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
  const cancelled = await cancelOpenJobs(
    tenantId,
    jobs.filter((j) => OPEN.includes(j.status)).map((j) => j.id),
    NOTE,
  );
  const cleared = await clearJobOutputsNow(
    tenantId,
    jobs.map((j) => j.id),
    now,
  );
  return {
    jobsCancelled: cancelled.length,
    outputsRemoved: new Set([...cancelled, ...cleared]).size,
  };
}
