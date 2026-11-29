/**
 * Document verification (M2 records, reviewed by staff). A record is `pending` until a
 * member of staff verifies it against the original, or rejects it with a reason the
 * family sees ("The photo is blurred — please upload a clearer copy"). Editing or
 * re-uploading a rejected record puts it back to `pending`.
 */
import type { AthleteDocument } from "../people/athletes";
import { daysBetween } from "../people/athletes";
import type { Id, Iso, IsoDate } from "../core/ids";

export type DocumentReviewState = "pending" | "verified" | "rejected";

export const REVIEW_STATE_LABELS: Record<DocumentReviewState, string> = {
  pending: "Waiting for review",
  verified: "Verified",
  rejected: "Needs a new copy",
};

/** The rejection fields an M2 document record carries once staff reject it. */
export interface DocumentRejection {
  rejectedBy: Id<"user">;
  rejectedAt: Iso;
  reason: string;
}

export type ReviewableDocument = Pick<AthleteDocument, "verifiedAt"> & {
  rejection?: DocumentRejection | null;
};

export function documentReviewState(d: ReviewableDocument): DocumentReviewState {
  if (d.verifiedAt) return "verified";
  if (d.rejection) return "rejected";
  return "pending";
}

/** Presets the reviewer can pick; free text is allowed too. */
export const REJECTION_REASONS = [
  "The photo is blurred or cut off",
  "The document has expired",
  "The name doesn't match the athlete",
  "Wrong document type",
  "Pages are missing",
] as const;

export function validateRejectionReason(reason: string | null | undefined): string | null {
  const r = reason?.trim() ?? "";
  if (r.length < 5) return "Tell the family why (at least a few words)";
  if (r.length > 300) return "Keep the reason under 300 characters";
  return null;
}

/** Why this decision can't be made, or null. Verifying twice is a no-op (idempotent). */
export function checkReviewDecision(
  d: ReviewableDocument,
  decision: "verify" | "reject",
): string | null {
  if (decision === "reject" && documentReviewState(d) === "verified")
    return "This document is already verified — edit it to ask for a new copy";
  return null;
}

/** Oldest first; medical forms (they gate eligibility) jump the queue. */
export function sortReviewQueue<
  T extends { type: string; uploadedAt: Iso; expiresOn: IsoDate | null },
>(rows: readonly T[], today: IsoDate): T[] {
  const urgency = (r: T) =>
    (r.type === "medical_form" ? 0 : 2) +
    (r.expiresOn && daysBetween(today, r.expiresOn) < 0 ? 1 : 0);
  return [...rows].sort(
    (a, b) => urgency(a) - urgency(b) || a.uploadedAt.localeCompare(b.uploadedAt),
  );
}
