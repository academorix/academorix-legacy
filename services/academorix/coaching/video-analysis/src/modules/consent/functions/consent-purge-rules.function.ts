// Academorix file contract:
// Purpose: the pure rules of the consent-withdrawal purge (ACA-2506 pilot blocker): which match jobs' own records say a withdrawn athlete can be in their footage, how far back the purge looks, and the audit entry it writes (ids and counts only).
// Boundary: pure functions only; no Encore, no database, no service call; reads ids from a job's stored consent and roster snapshots, never a name, a frame or an object key.
// Runtime: encore service (video-analysis), also plain node for tests
// Governing contract: apps/academorix/help/src/internal/adr/0073-video-analysis-cpu-doha.md (Addendum: phase B), apps/academorix/help/src/internal/runbooks/vision-pilot.md

import type { AuditInput } from "#lib/audit";

/*
 * A withdrawal of `video_analysis` or `video` (or, for skills, `skills_challenges`) must reach every
 * derived copy at once, never the bucket's 2-day lifecycle on `derived/` (consent-purge.ts):
 *  - a match can show the athlete when a track of it was linked or suggested to them, when any of
 *    its jobs recorded them: in the consent snapshot (`consent_record.identified`, read at
 *    creation and at the worker's start) or in the squad recorded at submit (`roster_snapshot`,
 *    cleared once the job settles), or when they were in the squad of the match's team on the
 *    match day (`squadShows`: the fixture's team and date against the athlete's placements). The
 *    last is what finds an athlete who never consented and was never tracked: their own records
 *    on a settled job say nothing about them;
 *  - a trial session can show a trialist when a track of it was linked to them, an assessment of
 *    it is theirs, one of its jobs' consent snapshots lists them, or it is a session of the trial
 *    slot they registered for (the withdrawal names the slot);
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

/** One placement of the athlete on a team, its dates as `YYYY-MM-DD` (open: no end yet). */
export interface TeamSpan {
  teamId: string;
  startedOn: string;
  endedOn: string | null;
}

const DAY_MS = 86_400_000;

/** A placement date's day in UTC, as epoch ms (start or end of it); NaN when it can't be read. */
const dayEdge = (d: string, edge: "start" | "end"): number =>
  /^\d{4}-\d{2}-\d{2}/.test(d)
    ? Date.parse(`${d.slice(0, 10)}T${edge === "start" ? "00:00:00.000" : "23:59:59.999"}Z`)
    : Number.NaN;

/**
 * Whether the athlete was in the squad of the match's team on the match day: a placement on that
 * team that had started, and had not yet ended, then. One day of slack either side (the match
 * time is read in UTC, the academy's own day may differ), and a date that can't be read counts as
 * covering the match: a purge errs towards removing.
 */
export function squadShows(
  match: { teamId: string; startsAt: Date },
  spans: readonly TeamSpan[],
): boolean {
  const at = match.startsAt.getTime();
  return spans.some((s) => {
    if (!s.teamId || s.teamId !== match.teamId) return false;
    const from = dayEdge(s.startedOn, "start");
    const to = s.endedOn === null ? Number.POSITIVE_INFINITY : dayEdge(s.endedOn, "end");
    if (Number.isNaN(at) || Number.isNaN(from) || Number.isNaN(to)) return true;
    return from <= at + DAY_MS && to >= at - DAY_MS;
  });
}

/** What one withdrawal removed: the matches it reached and counts (never a key or a name). */
export interface ConsentPurgeCounts {
  matchIds: string[];
  jobsCancelled: number;
  blursRemoved: number;
  outputsRemoved: number;
}

/** What one trialist's withdrawal removed of the trial sessions' derived copies and jobs. */
export interface TrialPurgeCounts {
  sessionIds: string[];
  jobsCancelled: number;
  blursRemoved: number;
  outputsRemoved: number;
}

/** The audit fields a trialist's withdrawal adds: how many sessions, jobs, blurs and outputs went. */
export function trialPurgeChanges(c: TrialPurgeCounts): NonNullable<AuditInput["changes"]> {
  return [
    { field: "sessions", after: c.sessionIds.length, class: "internal" },
    { field: "jobsCancelled", after: c.jobsCancelled, class: "internal" },
    { field: "blursRemoved", after: c.blursRemoved, class: "internal" },
    { field: "outputsRemoved", after: c.outputsRemoved, class: "internal" },
  ];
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
