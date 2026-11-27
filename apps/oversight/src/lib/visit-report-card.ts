import type {
  IntegrityLine,
  ReviewFlag,
  VisitReview,
  VisitReviewDecision,
  VisitReviewState,
  VisitTime,
  VisitTimeline,
} from "@academorix/oversight-api";

/*
 * The facts a closed visit's report card adds (wave 7 piece 2; pure, no React: the node test runs this file as it is):
 * the integrity line the inspector gave, the time on site, and, for the officials who review visits, what the app
 * flagged and what the review decided. Every one is a fact and a time, never a judgement of the inspector or the
 * academy. Who reads what: the visit's own inspector reads their integrity line and their time; an official who
 * reviews visits reads those, the app's flags and the review. Nobody else sees the line, the flags or the decision.
 */

export interface ReportAudience {
  /** The caller is the visit's own inspector. */
  inspector: boolean;
  /** The caller may review visits (`can.reviewVisits`). */
  reviewer: boolean;
}

export const reportAudienceOf = (
  canAnswer: boolean,
  can: { reviewVisits: boolean },
): ReportAudience => ({ inspector: canAnswer, reviewer: can.reviewVisits });

/** The integrity line is read by the inspector who gave it and by the office that reviews visits. */
export const showsIntegrity = (audience: ReportAudience): boolean =>
  audience.inspector || audience.reviewer;

/** The time on site is read by the inspector and by the office. */
export const showsTime = showsIntegrity;

/** The flags and the review's decision are the office's only. */
export const showsReview = (audience: ReportAudience): boolean => audience.reviewer;

/* ------------------------------------------------------------------------------------ the integrity line */

export type IntegrityFact =
  | { kind: "none" }
  /** `declaration` is `null` when there are no words to print (none were given, or they would name a person). */
  | { kind: "declared"; declaration: string | null };

/**
 * What the integrity line says, as said on the report. The server refuses a declaration that names a person; a
 * declaration that does anyway (an older row) is never printed: the line says only that an offer was declared.
 */
export function integrityFactOf(
  line: IntegrityLine | undefined,
  holdsAPerson: (text: string) => boolean,
): IntegrityFact | null {
  if (!line) return null;
  if (line.offered === "none") return { kind: "none" };
  const words = (line.declaration ?? "").trim();
  return { kind: "declared", declaration: words === "" || holdsAPerson(words) ? null : words };
}

/* ------------------------------------------------------------------------------------ the time on site */

export interface TimeFacts {
  onSiteSeconds: number;
  /** Seconds with the app out of sight: the office's reading only; `null` where the read does not carry it. */
  outOfAppSeconds: number | null;
  /** The phone's own clock times of the start and the end, where the read carries them. */
  from: string | null;
  to: string | null;
}

/** The inspector's own read: the time on site and when it began and ended. */
export const timeFactsOfTime = (
  time: Pick<VisitTime, "onSiteSeconds" | "startedAt" | "endedAt">,
): TimeFacts => ({
  onSiteSeconds: Math.max(0, time.onSiteSeconds),
  outOfAppSeconds: null,
  from: time.startedAt ?? null,
  to: time.endedAt ?? null,
});

/** The office's read, from the visit's timeline analysis. */
export const timeFactsOfTimeline = (analysis: VisitTimeline["analysis"]): TimeFacts => ({
  onSiteSeconds: Math.max(0, analysis.onSiteSeconds),
  outOfAppSeconds: Math.max(0, analysis.outOfAppSeconds),
  from: null,
  to: null,
});

/* ------------------------------------------------------------------------------------ the visit's review */

/** The queue has no filter by visit: its pages are read in turn, up to this many, until the visit's row is found. */
export const REVIEW_SCAN_PAGES = 5;
/** The size of a page of that read (the most the queue's contract allows in one). */
export const REVIEW_SCAN_PAGE_SIZE = 100;

export type ReviewLookup<T> =
  | { state: "found"; review: T }
  /** The whole queue was read: the visit is not in it (it was neither flagged nor picked). */
  | { state: "none" }
  /** Not in the pages read so far, and there is another page to read. */
  | { state: "more" }
  /** The pages that may be read are read and the visit is not among them: the queue is where to look. */
  | { state: "unknown" };

/** Finds the review of a visit among the rows read so far, and says whether to read another page. */
export function reviewLookupOf<T extends { inspectionId: string }>(input: {
  rows: readonly T[];
  inspectionId: string;
  /** The last page read has a cursor. */
  hasMore: boolean;
  /** How many pages are read. */
  pages: number;
  maxPages?: number;
}): ReviewLookup<T> {
  const review = input.rows.find((r) => r.inspectionId === input.inspectionId);
  if (review) return { state: "found", review };
  if (!input.hasMore) return { state: "none" };
  if (input.pages >= (input.maxPages ?? REVIEW_SCAN_PAGES)) return { state: "unknown" };
  return { state: "more" };
}

export interface ReviewFacts {
  /** What the app saw, each once, in the order given. */
  flags: readonly ReviewFlag[];
  /** `null` when the visit has no review row. */
  state: VisitReviewState | null;
  /** Only once decided. */
  decision: VisitReviewDecision | null;
}

/**
 * The flags and the decision of a visit's review. The review's own flags win; with no review row the timeline's flags
 * (the same rules, read for the visit) are what the app saw.
 */
export function reviewFactsOf(
  review: Pick<VisitReview, "flags" | "state" | "decision"> | undefined,
  timelineFlags: readonly ReviewFlag[],
): ReviewFacts {
  const flags = [...new Set(review ? review.flags : timelineFlags)];
  return {
    flags,
    state: review ? review.state : null,
    decision: review && review.state === "decided" ? (review.decision ?? null) : null,
  };
}
