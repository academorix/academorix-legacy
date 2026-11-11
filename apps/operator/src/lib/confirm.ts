/*
 * The second-factor gate's first question: which factors does the account already have? The
 * server answers (`GET /identity/me/security`); this only turns that into what the gate offers.
 * Setting up a new factor is offered only when the account has none, because a device that
 * already holds a passkey refuses to add another (InvalidStateError).
 */

export interface FactorsLike {
  passkeys: number;
  totp: boolean;
}

export type GatePlan = { kind: "confirm"; passkey: boolean; totp: boolean } | { kind: "enrol" };

export function gatePlan(factors: FactorsLike): GatePlan {
  const passkey = factors.passkeys > 0;
  const totp = factors.totp === true;
  return passkey || totp ? { kind: "confirm", passkey, totp } : { kind: "enrol" };
}

/** A code as typed for the confirm step (six digits, or a backup code as printed). */
export function confirmCodeReady(kind: "totp" | "backup", value: string): boolean {
  return kind === "totp" ? /^\d{6}$/.test(value) : value.trim().length >= 6;
}
