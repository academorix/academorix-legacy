/*
 * The second-factor gate's first question: which factors does the account already have? The
 * server answers (`GET /identity/me/security`); this only turns that into what the gate offers.
 * Setting up a new factor is offered only when the account has none, because a device that
 * already holds a passkey refuses to add another (InvalidStateError).
 */

export interface FactorsLike {
  passkeys: number;
  totp: boolean;
  /** Unused backup codes (ACA-2707: made with any second factor); null or absent: none counted. */
  backupCodesRemaining?: number | null;
}

export type GatePlan =
  | { kind: "confirm"; passkey: boolean; totp: boolean; backup: boolean }
  | { kind: "enrol" };

/**
 * Backup codes are offered only beside a factor they back (the server never takes one alone), so
 * "Use another way" lists them only for an account that has unused ones (ACA-2707).
 */
export function gatePlan(factors: FactorsLike): GatePlan {
  const passkey = factors.passkeys > 0;
  const totp = factors.totp === true;
  const backup = (passkey || totp) && (factors.backupCodesRemaining ?? 0) > 0;
  return passkey || totp ? { kind: "confirm", passkey, totp, backup } : { kind: "enrol" };
}

/**
 * The gate's plan while an enrolment is under way in it: it stays the enrolment. The server's
 * answer changes under the page as soon as a passkey is registered (the account now has one), and
 * a refetch then (window focus after the browser's prompt) must not swap the set-up for "Confirm
 * it's you" in the middle of it.
 */
export function gatePlanFor(factors: FactorsLike, enrolling: boolean): GatePlan {
  return enrolling ? { kind: "enrol" } : gatePlan(factors);
}

/** A code as typed for the confirm step (six digits, or a backup code as printed). */
export function confirmCodeReady(kind: "totp" | "backup", value: string): boolean {
  return kind === "totp" ? /^\d{6}$/.test(value) : value.trim().length >= 6;
}
