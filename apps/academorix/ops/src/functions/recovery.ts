/*
 * Operator recovery on the Ops sign-in gate and in Ops (ACA-2707), pure. The server decides every
 * step (services/id/identity/src/modules/identity/actions/operator-recovery.ts): who may ask, the waiting period, who may
 * approve, and whether THIS session may enrol a new factor. These only turn its answers into what
 * the page shows.
 */

export type RecoveryStatusLike =
  | "pending"
  | "approved"
  | "declined"
  | "cancelled"
  | "used"
  | "lapsed";

export interface MyRecoveryLike {
  request: { status: RecoveryStatusLike } | null;
  canEnrolNow: boolean;
}

/**
 * What the requester sees:
 *   none       never asked (or the last approval was used): "Ask for recovery"
 *   pending    asked; waiting for another operator (and the waiting period)
 *   signInAgain approved, but this session started before the approval: sign in again to enrol
 *   enrol      approved, and this session may enrol a new passkey or authenticator app now
 *   declined / lapsed   the last request ended without a usable approval: ask again
 *   (a request the operator withdrew, or one whose approval was used, reads as "none": ask again)
 */
export type RecoveryView = "none" | "pending" | "signInAgain" | "enrol" | "declined" | "lapsed";

export function recoveryView(my: MyRecoveryLike | null | undefined): RecoveryView {
  if (!my?.request) return "none";
  if (my.canEnrolNow) return "enrol";
  switch (my.request.status) {
    case "pending":
      return "pending";
    case "approved":
      return "signInAgain";
    case "declined":
      return "declined";
    case "lapsed":
      return "lapsed";
    default:
      // used (the approval did its job) and cancelled (the operator withdrew it): ask again.
      return "none";
  }
}

/** Whether the requester may ask (again) from this view. */
export const canAsk = (v: RecoveryView): boolean =>
  v === "none" || v === "declined" || v === "lapsed";

/** Whether the gate opens on the recovery panel instead of the factors (a request is under way). */
export const recoveryUnderWay = (v: RecoveryView): boolean =>
  v === "pending" || v === "signInAgain";

/** The approvers' list: open requests first (newest first within each), then the rest. */
export function sortRequests<T extends { status: RecoveryStatusLike; createdAt: string }>(
  rows: readonly T[],
): T[] {
  const open = (s: RecoveryStatusLike) => (s === "pending" ? 0 : 1);
  return [...rows].sort(
    (a, b) => open(a.status) - open(b.status) || b.createdAt.localeCompare(a.createdAt),
  );
}
