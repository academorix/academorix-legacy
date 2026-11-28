// Academorix file contract:
// Purpose: the pure rules of the consent-withdrawal purge (ACA-2506 pilot blocker): which match jobs' own records say a withdrawn athlete can be in their footage, how far back the purge looks, and the audit entry it writes (ids and counts only).
// Boundary: pure functions only; no Encore, no database, no service call; reads ids from a job's stored consent and roster snapshots, never a name, a frame or an object key.
// Runtime: encore service (video-analysis), also plain node for tests
// Governing contract: docs/adr/0073-video-analysis-cpu-doha.md (Addendum: phase B), docs/runbooks/vision-pilot.md

import type { AuditInput } from "../../lib/audit";

/*
 * A withdrawal of `video_analysis` or `video` (or, for skills, `skills_challenges`) must reach every
 * derived copy at once, never the bucket's 2-day lifecycle on `derived/` (consent-purge.ts):
 *  - a match can show the athlete when a track of it was linked or suggested to them, or when any
 *    of its jobs recorded them: in the consent snapshot (`consent_record.identified`, read at
 *    creation and at the worker's start) or in the squad recorded at submit (`roster_snapshot`);
 *  - a derived copy of a match exists only while its raw video does (30 days after upload; a blur
 *    never outlives its original), so the jobs read are those created in the last 31 days;
 *  - the audit entry names the athlete and counts what went: never a match's video, a key or a name.
 * Records are read loosely on purpose: a record that can't be parsed but still lists the athlete
 * counts as showing them (a purge errs towards removing).
 */

/** How far back a withdrawal looks for jobs: the raw video's 30 days, and one more. */
export const WITHDRAWAL_LOOKBACK_MS = 31 * 86_400_000;

/** The audit action of the purge (packages/figentra/audit actions.ts). */
export const CONSENT_PURGE_ACTION = "video_match.consent_purged";

const listsId = (list: unknown, athleteId: string, key: string | null): boolean => {
  if (!Array.isArray(list)) return false;
  for (const x of list) {
    if (key === null && x === athleteId) return true;
    if (key !== null && typeof x === "object" && x !== null && key in x) {
      const v: unknown = Object.entries(x).find(([k]) => k === key)?.[1];
      if (v === athleteId) return true;
    }
  }
  return false;
};

/** Whether a match job's own records say the athlete can be in its footage. */
export function jobRecordsShow(
  job: { consentRecord?: unknown; rosterSnapshot?: unknown },
  athleteId: string,
): boolean {
  if (!athleteId) return false;
  const c = job.consentRecord;
  const identified =
    typeof c === "object" && c !== null && !Array.isArray(c)
      ? Object.entries(c).find(([k]) => k === "identified")?.[1]
      : undefined;
  return (
    listsId(identified, athleteId, null) || listsId(job.rosterSnapshot, athleteId, "athleteId")
  );
}

/** What one withdrawal removed: the matches it reached and counts (never a key or a name). */
export interface ConsentPurgeCounts {
  matchIds: string[];
  jobsCancelled: number;
  blursRemoved: number;
  outputsRemoved: number;
}

/** The audit entry of one purge: the athlete's id, the consent kind and counts only. */
export function consentPurgeAudit(
  tenantId: string,
  msg: { athleteId: string; kind: string; occurredAt: string },
  c: ConsentPurgeCounts,
): AuditInput {
  return {
    action: CONSENT_PURGE_ACTION,
    scopePath: "",
    target: { type: "video_match", id: msg.athleteId, label: msg.kind, athleteId: msg.athleteId },
    changes: [
      { field: "matches", after: c.matchIds.length, class: "internal" },
      { field: "jobsCancelled", after: c.jobsCancelled, class: "internal" },
      { field: "blursRemoved", after: c.blursRemoved, class: "internal" },
      { field: "outputsRemoved", after: c.outputsRemoved, class: "internal" },
    ],
    dedupeKey: `video-consent-purge:${tenantId}:${msg.athleteId}:${msg.occurredAt}`,
  };
}
