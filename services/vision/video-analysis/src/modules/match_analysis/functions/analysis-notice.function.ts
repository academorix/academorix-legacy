// Academorix file contract:
// Purpose: tells the coach who started a video analysis, once, when it is ready for review or could not finish.
// Boundary: kind-only copy and ids; never a child, team, opponent or error text; best effort, never fails the job; recipient is the job's starter only.
// Runtime: encore service (video-analysis)
// Governing contract: apps/academorix/docs/src/internal/adr/0041-video-analysis-pipeline.md

import { STAFF_PUSH_COPY } from "@academorix/domain";
import { APIError } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { notifications } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";

/*
 * The coach hears when a video analysis settles: "ready for review" or "could not finish". Only the
 * coach who started the job (`VideoJobRow.startedBy`) is told, in the console inbox and on the
 * phone (in-app + push) through the notifications service; no permission lookup. The copy is
 * kind-only (`STAFF_PUSH_COPY`): no child, team, opponent, count or error detail. Best effort and
 * never fails the job (the highlights reel notice's pattern); the dedupe key makes a retry, the
 * poll cron and a replayed callback tell the coach once.
 */

export type AnalysisOutcome = "ready" | "failed";

export interface AnalysisNotice {
  jobId: string;
  matchId: string;
  fixtureId: string;
  outcome: AnalysisOutcome;
  /** `VideoJobRow.startedBy`: null (a job with no recorded starter) tells nobody. */
  startedBy: string | null;
}

/** The caller is the session-shaped caller of the job (tenant from our row, never an input). */
export async function noticeCoach(
  a: AuthData & { tenantID: string },
  n: AnalysisNotice,
): Promise<void> {
  if (!n.startedBy) return;
  const kind = n.outcome === "ready" ? "video_analysis_ready" : "video_analysis_failed";
  const copy = STAFF_PUSH_COPY[kind];
  try {
    await notifications.emitIntents(
      {
        intents: [
          {
            category: "staff",
            kind,
            dedupeKey: `video-analysis:${n.jobId}:${n.outcome}:${n.startedBy}`,
            recipientUserId: n.startedBy,
            title: copy.title,
            body: copy.body,
            // Ready: the inbox only; could not finish: the inbox and a push.
            channels: n.outcome === "ready" ? ["in_app"] : ["in_app", "push"],
            data: { matchId: n.matchId, fixtureId: n.fixtureId },
          },
        ],
      },
      { authData: a },
    );
  } catch (e) {
    // The analysis is settled either way; the video page shows its state.
    warn("video: coach notification failed", {
      job: n.jobId,
      outcome: n.outcome,
      error: e instanceof APIError ? e.code : "error",
    });
  }
}
