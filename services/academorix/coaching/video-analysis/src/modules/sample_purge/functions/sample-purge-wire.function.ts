// Academorix file contract:
// Purpose: the wire shapes of the operator's sample-result purge (what it removed, or would remove, per academy).
// Boundary: operators only; academy ids and counts, never an athlete, a name, a value or a video.
// Runtime: types only (video-analysis serves them; support passes them to the Ops caller)
// Governing contract: apps/academorix/help/src/internal/standards/ui.md "Sample results"; CTO ruling 27 Nov 2026 (G-15 follow-up)

/** Counts for one academy, or the totals. In report mode, what a delete would remove. */
export interface VideoSamplePurgeCountsWire {
  /** Matches whose result is the demo engine's (any status). */
  sampleMatches: number;
  /** Skills attempts the demo engine scored. */
  sampleAttempts: number;
  /** Development `video.*` readings recorded from an approved sample match. */
  videoReadings: number;
  /** PlayerCard suggestions created from those readings (every status). */
  suggestions: number;
  /** Of those, how many a coach had already approved or rejected (removed too; counted apart). */
  suggestionsDecided: number;
  /** `skills.*` progress readings from a sample attempt. */
  skillReadings: number;
  /** Coach Studio boards opened from a sample match's moment (archived: Studio never deletes). */
  boards: number;
  /** Keys a real result shares (same athlete, same time): left alone, never guessed. */
  ambiguous: number;
}

export interface VideoSamplePurgeAcademyWire extends VideoSamplePurgeCountsWire {
  tenantId: string;
}

export interface VideoSamplePurgeWire {
  /** delete | report (production reports unless the owner-confirmed flag was set). */
  mode: "delete" | "report";
  /** The server's environment is production (decided server-side, never by the request). */
  production: boolean;
  /** Academies with anything sample (a match or an attempt the demo engine made). */
  academies: VideoSamplePurgeAcademyWire[];
  totals: VideoSamplePurgeCountsWire;
}

export interface VideoSamplePurgeRequest {
  /** One academy (`ten_…`); absent = every academy video-analysis knows. */
  tenantId?: string | null;
  /** Only count, whatever the environment. */
  reportOnly?: boolean | null;
  /**
   * Production only: the owner confirmed this delete. Without it production reports counts and
   * deletes nothing. Ignored elsewhere.
   */
  ownerConfirmedProduction?: boolean | null;
  /** The operator's reason (support validates it; kept on the audit entry). */
  reason: string;
}
