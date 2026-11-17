// Academorix file contract:
// Purpose: wire, part of this unit.
// Boundary: what wire declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import type { Header } from "encore.dev/api";

import type { CaseStatus, Reason } from "./domain";

/*
 * The shapes the verification endpoints answer with, and the one named request type the generator
 * cannot write (the typed client names it, so it keeps its name: `ConsentRequest`).
 */

export interface VerificationCaseWire {
  id: string;
  purpose: string;
  status: CaseStatus;
  /** A safe reason code, never provider detail. */
  reason: Reason | null;
  policyVersion: string;
  attempts: number;
  attemptsLeft: number;
  consented: boolean;
  createdAt: string;
  verifiedAt: string | null;
}

export interface VerificationBadgeWire {
  userId: string;
  verified: boolean;
  verifiedAt: string | null;
}

export interface SessionWire {
  attemptId: string;
  /** Short-lived URL the client opens; never stored beyond this response. */
  launchUrl: string;
}

export interface ConsentRequest {
  id: string;
  idempotencyKey: Header<"Idempotency-Key">;
  /** The notice text version the person saw (from the client's i18n bundle). */
  noticeVersion: string;
  locale: string;
}
