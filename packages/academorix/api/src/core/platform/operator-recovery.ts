import type { Idempotent } from "../idempotency";

/*
 * Operator recovery (ACA-2707; services/id/identity/src/modules/identity/actions/operator-recovery.ts and the Ops side in
 * services/platform/support/src/modules/support/actions/operator-recovery.ts). An operator who can use none of their second
 * factors asks after the email link; another operator holding `platform_config` decides after the
 * wait (24 hours by default, a platform setting that can only lengthen it). An approval clears the
 * factors they could not use and lets their next sign-in enrol a new one; they may withdraw a
 * pending request. "Reset second step" on the roster (ACA-2707 wave 0) takes two operators: one
 * holding `roster` asks, ANOTHER holding `roster` or `platform_config` approves. The server decides
 * everything here, the page only presents it.
 */

export type OperatorRecoveryStatus =
  | "pending"
  | "approved"
  | "declined"
  | "cancelled"
  | "used"
  | "lapsed";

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

export type OperatorFactorResetStatus =
  | "pending"
  | "approved"
  | "declined"
  | "cancelled"
  | "lapsed";

/** One "Reset second step" request as an operator sees it. */
export interface OperatorFactorReset {
  id: string;
  status: OperatorFactorResetStatus;
  targetId: string;
  targetName: string;
  requestedById: string;
  requestedByName: string;
  /** The asker's reason. */
  reason: string;
  createdAt: string;
  /** It can be approved until this time (ISO). */
  expiresAt: string;
  decidedAt: string | null;
  /** Presentation only: this operator may approve / decline it now (the server decides again). */
  canApprove: boolean;
  canDecline: boolean;
  /** Presentation only: this operator asked for it and may withdraw it. */
  canCancel: boolean;
}

/** approve / decline: a second operator; cancel: the asker withdraws their own request. */
export type OperatorFactorResetDecision = "approve" | "decline" | "cancel";

export interface OperatorFactorResetOutcome {
  status: OperatorFactorResetStatus;
  /**
   * An approval reopened the target's 7-day set-up window. False for a decline or a withdrawal, and
   * when that write failed after the factors were cleared (ask again and approve to reopen it).
   */
  enrolmentReopened: boolean;
  /** What an approval cleared (null for a decline or a withdrawal). */
  reset: {
    totpRemoved: boolean;
    passkeysRemoved: number;
    backupCodesRemoved: number;
    sessionsEnded: number;
  } | null;
}

export interface OperatorRecoveryApi {
  /** `GET /identity/me/operator-recovery` — the caller's own latest request (operators only). */
  myOperatorRecovery(): Promise<MyOperatorRecovery>;
  /**
   * `POST /identity/me/operator-recovery` — ask for recovery; asking again returns the open
   * request. Restores nothing by itself.
   */
  requestOperatorRecovery(input: Idempotent): Promise<OperatorRecovery>;
  /**
   * `POST /identity/me/operator-recovery/cancel` — withdraw one's own request while it is pending
   * (`identity_operator_recovery_not_pending` otherwise).
   */
  cancelMyOperatorRecovery(input: Idempotent): Promise<OperatorRecovery>;
  /** `GET /support/operator/recovery-requests` — open and recent requests (`platform_config`). */
  operatorRecoveryRequests(): Promise<readonly OperatorRecoveryRequestView[]>;
  /**
   * `PUT /support/operator/recovery-requests/:id/decision` — approve or decline, with a reason
   * (`platform_config` and a fresh second factor: `operator_step_up_required` otherwise).
   */
  decideOperatorRecovery(
    input: Idempotent & { id: string; decision: OperatorRecoveryDecision; reason: string },
  ): Promise<{ status: string }>;
  /**
   * `GET /support/operator/factor-resets` — pending and recent "Reset second step" requests
   * (`roster` or `platform_config`).
   */
  operatorFactorResets(): Promise<readonly OperatorFactorReset[]>;
  /**
   * `PUT /support/operator/factor-resets/:id/decision` — approve or decline (another operator holding
   * `roster` or `platform_config`, never the asker or the target) or withdraw (the asker), with a
   * reason and a fresh second factor (`operator_step_up_required` otherwise).
   */
  decideOperatorFactorReset(
    input: Idempotent & { id: string; decision: OperatorFactorResetDecision; reason: string },
  ): Promise<OperatorFactorResetOutcome>;
}
