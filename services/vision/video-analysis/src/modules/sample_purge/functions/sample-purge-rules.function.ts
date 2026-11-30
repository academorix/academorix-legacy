/*
 * Removing what sample results left behind (CTO ruling 27 Nov 2026, the G-15 follow-up). Before
 * `mayLeaveVideoAnalysis` (sample-result.ts), the demo engine's output could be copied out of
 * video-analysis, where no "Sample result" label goes: approving a sample match recorded
 * development readings (and, from three matches on, PlayerCard suggestions), a sample skills score
 * counted on progress, and a sample moment could be opened as a Coach Studio board.
 *
 * This file decides WHAT goes, only from links that exist — the keys each copy was written with,
 * never a guess from its values:
 *   - video readings and PlayerCard suggestions: development keyed them by (athlete, kick-off).
 *     `approveMatch` sent the match's linked athletes with measuredAt = the match's `startsAt`,
 *     every reading is written at that time and a suggestion is created at it. So the keys of a
 *     sample match are its linked athletes at its kick-off. A key a real (non-sample) approved
 *     match of the same academy also has (the same athlete at the same kick-off) is ambiguous and
 *     left alone.
 *   - skills progress: one reading per counted attempt, keyed by (athlete, `skills.<kind>`, the
 *     attempt's `createdAt`) — `toProgress`. The same rule against real attempts.
 *   - Coach Studio boards: the board id the open audited (`video_match.moment_opened`, field
 *     `boardId`) for a sample match; audit hands them over (platform/audit/src/modules/audit/actions/sample-links.action.ts).
 * And HOW (`purgeMode`): development and staging delete; production only reports counts unless the
 * caller passes the owner-confirmed flag. Production is the server's own environment, never a
 * request field.
 *
 * No imports on purpose: pure, so the unit tests run without Encore.
 */

/** A match of the academy as the purge sees it. */
export interface PurgeMatchFacts {
  id: string;
  /** created | … | review | approved */
  status: string;
  /** The kick-off: development's readings were written at this time. */
  startsAt: Date;
  /** Its result is the demo engine's (`matchSample`: the run whose output it shows). */
  sample: boolean;
  /** Athletes linked to a track of the match now (a withdrawal unlinks, and development forgets). */
  athleteIds: readonly string[];
}

/** A skills attempt that ran (it has a runner). */
export interface PurgeAttemptFacts {
  id: string;
  athleteId: string;
  /** The challenge's kind (`skills.<kind>` on progress). */
  kind: string;
  createdAt: Date;
  /** Scored by the demo engine (`isSampleResult(runner)`). */
  sample: boolean;
}

export interface VideoKey {
  athleteId: string;
  /** ISO time: the reading's `measured_at`, the suggestion's `created_at`. */
  measuredAt: string;
}

export interface SkillKey {
  athleteId: string;
  kind: string;
  /** ISO time: the reading's `measured_at`. */
  measuredAt: string;
}

const videoKey = (athleteId: string, at: Date) => `${athleteId}|${at.toISOString()}`;
const skillKey = (athleteId: string, kind: string, at: Date) =>
  `${athleteId}|${kind}|${at.toISOString()}`;

/**
 * The (athlete, kick-off) keys of approved sample matches, minus any a real approved match also
 * has; and every sample match's id (any status: a moment can be opened before approval).
 */
export function sampleVideoKeys(matches: readonly PurgeMatchFacts[]): {
  keys: VideoKey[];
  approvedSampleMatchIds: string[];
  sampleMatchIds: string[];
  ambiguous: number;
} {
  const real = new Set<string>();
  for (const m of matches)
    if (m.status === "approved" && !m.sample)
      for (const a of m.athleteIds) real.add(videoKey(a, m.startsAt));
  const seen = new Set<string>();
  const keys: VideoKey[] = [];
  let ambiguous = 0;
  for (const m of matches) {
    if (m.status !== "approved" || !m.sample) continue;
    for (const a of m.athleteIds) {
      const k = videoKey(a, m.startsAt);
      if (seen.has(k)) continue;
      seen.add(k);
      if (real.has(k)) ambiguous++;
      else keys.push({ athleteId: a, measuredAt: m.startsAt.toISOString() });
    }
  }
  return {
    keys,
    approvedSampleMatchIds: matches
      .filter((m) => m.sample && m.status === "approved")
      .map((m) => m.id),
    sampleMatchIds: matches.filter((m) => m.sample).map((m) => m.id),
    ambiguous,
  };
}

/** The (athlete, kind, time) keys of sample attempts, minus any a real attempt also has. */
export function sampleSkillKeys(attempts: readonly PurgeAttemptFacts[]): {
  keys: SkillKey[];
  attemptIds: string[];
  ambiguous: number;
} {
  const real = new Set(
    attempts.filter((x) => !x.sample).map((x) => skillKey(x.athleteId, x.kind, x.createdAt)),
  );
  const seen = new Set<string>();
  const keys: SkillKey[] = [];
  const attemptIds: string[] = [];
  let ambiguous = 0;
  for (const x of attempts) {
    if (!x.sample) continue;
    attemptIds.push(x.id);
    const k = skillKey(x.athleteId, x.kind, x.createdAt);
    if (seen.has(k)) continue;
    seen.add(k);
    if (real.has(k)) ambiguous++;
    else keys.push({ athleteId: x.athleteId, kind: x.kind, measuredAt: x.createdAt.toISOString() });
  }
  return { keys, attemptIds, ambiguous };
}

export type SamplePurgeMode = "delete" | "report";

/**
 * Delete or only count. Development and staging delete unless the caller asks for a report;
 * production reports unless the owner-confirmed flag is set (and still reports when a report is
 * asked for).
 */
export function purgeMode(
  production: boolean,
  req: { reportOnly?: boolean | null; ownerConfirmedProduction?: boolean | null },
): SamplePurgeMode {
  if (req.reportOnly === true) return "report";
  if (!production) return "delete";
  return req.ownerConfirmedProduction === true ? "delete" : "report";
}

/** At most this many ids of each kind go into the audit entry (the counts are always whole). */
export const AUDIT_IDS_MAX = 200;

/** Ids for the audit entry: sorted, at most AUDIT_IDS_MAX. */
export const auditIds = (ids: readonly string[]): string[] =>
  [...new Set(ids)].sort().slice(0, AUDIT_IDS_MAX);
