import type { Idempotent } from "./idempotency";

/*
 * Operator recovery (ACA-2707; services/platform/identity/operator-recovery.ts and the Ops side in
 * services/platform/support/operator-recovery.ts). An operator who can use none of their second
 * factors asks after the email link; another operator holding `platform_config` decides after a
 * 24-hour wait. An approval only lets the requester's next sign-in enrol a new factor: the server
 * decides everything here, the page only presents it.
 */

export type OperatorRecoveryStatus = "pending" | "approved" | "declined" | "used" | "lapsed";

export interface OperatorRecovery {
  id: string;
  status: OperatorRecoveryStatus;
  createdAt: string;
  /** No approval before this time (ISO): the waiting period. */
  waitUntil: string;
  decidedAt: string | null;
  /** An approval can be used until this time (ISO). */
  usableUntil: string | null;
}

export interface MyOperatorRecovery {
  /** The latest request (null: never asked). */
  request: OperatorRecovery | null;
  /** This session may enrol a new passkey or authenticator app now. */
  canEnrolNow: boolean;
  /** The waiting period in hours. */
  waitHours: number;
}

export interface OperatorRecoveryRequestView extends OperatorRecovery {
  requesterId: string;
  requesterName: string;
  /** Presentation only: this operator may approve / decline it now (the server decides again). */
  canApprove: boolean;
  canDecline: boolean;
}

export type OperatorRecoveryDecision = "approve" | "decline";

export interface OperatorRecoveryApi {
  /** `GET /identity/me/operator-recovery` — the caller's own latest request (operators only). */
  myOperatorRecovery(): Promise<MyOperatorRecovery>;
  /**
   * `POST /identity/me/operator-recovery` — ask for recovery; asking again returns the open
   * request. Restores nothing by itself.
   */
  requestOperatorRecovery(input: Idempotent): Promise<OperatorRecovery>;
  /** `GET /support/operator/recovery-requests` — open and recent requests (`platform_config`). */
  operatorRecoveryRequests(): Promise<readonly OperatorRecoveryRequestView[]>;
  /**
   * `PUT /support/operator/recovery-requests/:id/decision` — approve or decline, with a reason
   * (`platform_config` and a fresh second factor: `operator_step_up_required` otherwise).
   */
  decideOperatorRecovery(
    input: Idempotent & { id: string; decision: OperatorRecoveryDecision; reason: string },
  ): Promise<{ status: string }>;
}
