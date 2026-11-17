/*
 * The runtime half of the verification contract part: the business party roles and the review
 * rules the console mirrors. `verification.ts` is generated (from
 * tools/scripts/data/contract-parts/verification.json) and re-exports this file, so every name is
 * still imported from "./verification".
 */
import type { ReviewAction, ReviewReason, VerificationStatus } from "./verification";

/** Roles a person can hold in the business check (verification `PARTY_ROLES`). */
export const BUSINESS_PARTY_ROLES = [
  "director",
  "officer",
  "shareholder",
  "ubo",
  "authorized_representative",
] as const;
export type BusinessPartyRole = (typeof BUSINESS_PARTY_ROLES)[number];

/**
 * The reason codes each action accepts - mirrors `REVIEW_REASONS` in
 * services/platform/verification/domain.ts, which re-validates every decision (a drift answers
 * `invalid_argument`, never a wrong decision; review-domain.test.ts there fails on a drift).
 */
export const REVIEW_REASONS: Readonly<Record<ReviewAction, readonly ReviewReason[]>> = {
  approve: ["documents_consistent", "appeal_upheld"],
  reject: [
    "document_expired",
    "unsupported_document",
    "data_mismatch",
    "face_match_failed",
    "liveness_failed",
    "possible_duplicate",
    "suspected_fraud",
    "appeal_denied",
  ],
  request_resubmission: [
    "document_expired",
    "document_unreadable",
    "unsupported_document",
    "data_mismatch",
  ],
  escalate: ["needs_senior_review", "suspected_fraud", "possible_duplicate"],
  provider_issue: ["provider_unavailable"],
};

export const REVIEW_ACTIONS = Object.keys(REVIEW_REASONS) as readonly ReviewAction[];

/** Statuses a reviewer may decide (verification `REVIEWABLE`). */
export const REVIEWABLE_STATUSES: readonly VerificationStatus[] = ["submitted", "needs_review"];
