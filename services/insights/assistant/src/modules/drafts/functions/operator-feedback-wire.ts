/** Wire types of the AI feedback review (shared with support, which serves the operator view). */

/** The verdicts of `drafts.ts` `FEEDBACK_VERDICTS`. */
export type FeedbackVerdict = "useful" | "wrong" | "not_needed" | "tone";

export interface FeedbackGroupWire {
  capability: string;
  model: string;
  /** The price table the answer was charged with (null for answers before ADR 0038). */
  priceVersion: string | null;
  /** Answers saved as drafts in the window. */
  drafts: number;
  /** Drafts the output checks held (no text kept). */
  held: number;
  /** Thumbs up (`useful`). */
  up: number;
  /** Thumbs down, any reason. */
  down: number;
  /** The reasons given with a thumbs down. */
  reasons: { wrong: number; notNeeded: number; tone: number };
}

export interface FeedbackSampleWire {
  draftId: string;
  capability: string;
  model: string;
  verdict: string;
  /** The asker's note (≤ 500 characters). */
  note: string;
  /** The draft text ('' when it was held). */
  text: string;
  createdAt: string;
}

export interface OperatorFeedbackWire {
  /** Days covered (drafts are kept 90 days). */
  days: number;
  /** "operator" = counts across academies; "session" = one academy inside a support session. */
  view: "operator" | "session";
  groups: FeedbackGroupWire[];
  /** Rated-down drafts with text: inside a support session only; [] otherwise. */
  samples: FeedbackSampleWire[];
}
