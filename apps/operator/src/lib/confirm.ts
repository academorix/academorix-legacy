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

/**
 * The gate's plan while an enrolment is under way in it: it stays the enrolment. The server's
 * answer changes under the page as soon as a passkey is registered (the account now has one), and
 * a refetch then (window focus after the browser's prompt) must not swap the set-up for "Confirm
 * it's you" in the middle of it.
 */
export function gatePlanFor(factors: FactorsLike, enrolling: boolean): GatePlan {
  return enrolling ? { kind: "enrol" } : gatePlan(factors);
}

/**
 * The passkey prompt that opens by itself (ACA-2432) failed: what the page shows. A browser that
 * wants a click first and a closed prompt both arrive as NotAllowedError (a page can't tell them
 * apart, by design): the passkey button is offered quietly, with no line and no spinner. A network
 * failure is said. Anything else is the same quiet fallback: the button is there (and the code,
 * where the account has an authenticator).
 */
export function autoPasskeyFallback(e: unknown): "quiet" | "network" {
  const code = e !== null && typeof e === "object" ? (e as { code?: unknown }).code : undefined;
  return e instanceof TypeError || code === "network" ? "network" : "quiet";
}

/** The listed session this page is signed in with (its revoke handle), or null. */
export function currentSessionHandle(
  list: readonly { sessionId: string; current: boolean }[],
): string | null {
  return list.find((s) => s.current)?.sessionId || null;
}

/**
 * After a passkey assertion signed this page in again, the session it had before (an emailed-code
 * session with no factor, or a lapsed one) is ended (ACA-2432): it is no longer in the browser,
 * but it would live on until it expired. Never the new session; a failure changes nothing for the
 * person (the old session still expires on its own), so it is swallowed.
 */
export async function retirePrevious(
  previous: string | null,
  now: string | null,
  revoke: (handle: string) => Promise<void>,
): Promise<boolean> {
  if (!previous || previous === now) return false;
  try {
    await revoke(previous);
    return true;
  } catch {
    return false;
  }
}

/** A code as typed for the confirm step (six digits, or a backup code as printed). */
export function confirmCodeReady(kind: "totp" | "backup", value: string): boolean {
  return kind === "totp" ? /^\d{6}$/.test(value) : value.trim().length >= 6;
}
