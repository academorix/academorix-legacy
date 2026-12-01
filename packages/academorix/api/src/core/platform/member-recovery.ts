/*
 * A member's self-serve recovery after losing every second factor (ACA-2768;
 * services/id/identity/src/modules/identity/actions/member-recovery.ts). None of these routes is signed in: the person
 * can't finish signing in, which is the point. The server decides everything; a page only asks and
 * presents:
 *
 *   startMemberRecovery    the address and this browser's challenge (SHA-256 of a verifier it
 *                          keeps): a code is emailed. The same answer for every address.
 *   verifyMemberRecovery   the code and the verifier, from the same browser: the waiting request
 *                          (nothing is removed before `waitUntil`) and a status token to keep
 *   memberRecoveryStatus   the request again, by that status token
 *   cancelMemberRecovery   "This wasn't me" (the emailed link's token): stops it and signs every
 *                          device out
 */

export type MemberRecoveryStatus = "waiting" | "cancelled" | "completed" | "closed" | "refused";

export interface MemberRecoveryView {
  status: MemberRecoveryStatus;
  /** Nothing changes before this time (ISO). */
  waitUntil: string;
  /** After completion: set-up is due until this time (ISO); null before. */
  enrolUntil: string | null;
  /** A verified identity shortened the wait. */
  shortened: boolean;
}

export interface MemberRecoveryStarted extends MemberRecoveryView {
  /** Keep it in this browser (session storage) to read the request again. */
  statusToken: string;
}

export interface MemberRecoveryCancelled {
  /** cancelled: the wait was stopped; closed: the set-up window was closed; ended: it had ended. */
  outcome: "cancelled" | "closed" | "ended";
  sessionsEnded: number;
}

export interface MemberRecoveryApi {
  /** `POST /identity/recovery/start` — email a code; resolves the same for every address. */
  startMemberRecovery(input: {
    email: string;
    challenge: string;
    locale?: string;
  }): Promise<{ status: "code_sent" }>;
  /** `POST /identity/recovery/verify` — the code, in the browser that asked, opens the request. */
  verifyMemberRecovery(input: {
    email: string;
    code: string;
    verifier: string;
  }): Promise<MemberRecoveryStarted>;
  /** `POST /identity/recovery/status` — the request, by this browser's status token. */
  memberRecoveryStatus(input: { token: string }): Promise<MemberRecoveryView>;
  /** `POST /identity/recovery/cancel` — "This wasn't me": stop it and sign every device out. */
  cancelMemberRecovery(input: { token: string }): Promise<MemberRecoveryCancelled>;
}
