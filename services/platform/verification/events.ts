import { Topic } from "encore.dev/pubsub";

/*
 * verification's domain event (v1). Staged in the state change's transaction (outbox.ts) and
 * published after commit — at-least-once, so a subscriber dedupes on `dedupeKey`. It carries ids,
 * statuses, SAFE reason codes, the tenant and the policy version: never a document, a name, a
 * date of birth, a registration number or a restricted (anti-fraud) reason.
 *
 * A result is a fact, never a permission: the subscribing domain service (17.6) decides what a
 * verified result allows. A verified business never grants an admin right.
 */

export type VerificationEventName =
  | "verification.case-created"
  | "verification.session-created"
  | "verification.status-changed"
  | "verification.verified"
  | "verification.rejected"
  | "verification.pending-review"
  | "verification.expired"
  | "verification.cancelled"
  | "verification.consent-recorded"
  | "verification.consent-withdrawn"
  | "verification.evidence-deletion-requested"
  | "verification.party-updated";
export const VERIFICATION_EVENT_NAMES: readonly VerificationEventName[] = [
  "verification.case-created",
  "verification.session-created",
  "verification.status-changed",
  "verification.verified",
  "verification.rejected",
  "verification.pending-review",
  "verification.expired",
  "verification.cancelled",
  "verification.consent-recorded",
  "verification.consent-withdrawn",
  "verification.evidence-deletion-requested",
  "verification.party-updated",
];

export interface VerificationChangedV1 {
  version: 1;
  dedupeKey: string;
  name: VerificationEventName;
  tenantId: string;
  caseId: string;
  /** The KYB parent, for a linked key-person case. */
  parentCaseId: string | null;
  subjectKind: "individual" | "organization";
  /** The person verified; null for a business or a key person who is not one of our users. */
  subjectUserId: string | null;
  purpose: string;
  status: string;
  previousStatus: string | null;
  /** Safe reason codes only. */
  reasons: string[];
  policyVersion: string;
  verifiedAt: string | null;
  expiresAt: string | null;
  occurredAt: string;
}

export const verificationChanged = new Topic<VerificationChangedV1>("verification-changed", {
  deliveryGuarantee: "at-least-once",
});
