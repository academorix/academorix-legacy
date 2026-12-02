// Academorix file contract:
// Purpose: which stored file a remote video job's worker reads, by the job's kind: the match video, the trial session's video or the skills clip.
// Boundary: reads our own rows only (tenant from the job's row); never a URL, never input from the worker.
// Runtime: encore service (video-analysis)
// Governing contract: apps/academorix/docs/src/internal/adr/0073-video-analysis-cpu-doha.md

import { withTenant } from "@academorix/db";

import { VideoBlurRow } from "../../blur/functions/blur-entities.function";
import { VideoMatchRow, type VideoJob } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { SkillAttemptRow } from "../../skills_challenges/functions/skills-entities.function";
import { TrialVideoSessionRow } from "../../trial_day/functions/trial-entities.function";

/** The file a job's worker reads: its owner (the files service's slot owner) and file id. */
export interface KindInput {
  ownerId: string;
  fileId: string;
}

/**
 * Which stored file this job reads, from our rows only: the match video (a match, a highlight
 * cut), the trial session's video, the skills attempt's clip, or (a blur pass) the original its
 * blur row names. Null when it is gone (the raw
 * video's 30 days ended, the clip was removed): the job then fails `input_unavailable`.
 */
export async function kindInput(
  tenantId: string,
  job: Pick<VideoJob, "kind" | "matchId" | "ownerId" | "workerSpec">,
): Promise<KindInput | null> {
  return withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    switch (job.kind) {
      case "match":
      case "highlights": {
        const m = await em.findOne(VideoMatchRow, { id: job.matchId as never });
        return m?.fileId && m.videoState === "stored" ? { ownerId: m.id, fileId: m.fileId } : null;
      }
      case "trial_analysis":
      case "trial_clips": {
        const s = await em.findOne(TrialVideoSessionRow, { id: trialSessionOf(job) as never });
        return s?.fileId && s.videoState === "stored" ? { ownerId: s.id, fileId: s.fileId } : null;
      }
      case "skills": {
        const x = await em.findOne(SkillAttemptRow, { id: job.ownerId as never });
        return x?.fileId && x.clipState === "stored" ? { ownerId: x.id, fileId: x.fileId } : null;
      }
      case "blur": {
        // The blur pass reads the ORIGINAL of the file its blur row names (the CPU job, in Doha);
        // the files service checks the slot is still stored for that owner.
        const b = await em.findOne(VideoBlurRow, { id: job.ownerId ?? "" });
        return b && !b.deletedAt ? { ownerId: b.ownerId, fileId: b.fileId } : null;
      }
      default:
        return null;
    }
  });
}

/** A trial job's session: the analysis works for the session; a clip job's spec names it. */
export function trialSessionOf(job: Pick<VideoJob, "kind" | "ownerId" | "workerSpec">): string {
  if (job.kind === "trial_analysis") return job.ownerId ?? "";
  const s = (job.workerSpec as { sessionId?: unknown } | null)?.sessionId;
  return typeof s === "string" ? s : "";
}
