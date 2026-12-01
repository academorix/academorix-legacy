/*
 * A factor change identity refused for this session (ACA-2432, ACA-2437; fresh since ACA-2769), and
 * what the page does about it. Once the account has a factor, removing a passkey, turning the
 * authenticator off, reading or re-keying it, finishing an enrolment and changing the address need a
 * session that proved a strong factor in the last few minutes (identity/member-factor-rule.ts).
 * An account with no factor sets up its first passkey or authenticator only from a session that
 * proved the code emailed to its own address in those minutes (ACA-2769 D1): the same refusal.
 *
 *   second_factor_required (identity client)   → "Confirm it's you" (passkey on this session,
 *   step_up_required (API)                       authenticator code, backup code, or the emailed
 *                                                code when the server's step-up answer allows it;
 *                                                a passkey-only account confirms there too,
 *                                                ACA-2901), then the same action once more
 *   step_up_authenticator_required (API)       → a line: turn on an authenticator or a passkey first
 *   unauthenticated (SESSION_NOT_FRESH)        → a line: sign in again first
 *
 * Pure, so the refusal → confirm → retry order is tested without React.
 */

export type RefusalRoute = "confirm" | "turn_on_factor" | "fresh_sign_in" | null;

const fieldOf = (e: unknown, k: string): unknown =>
  e !== null && typeof e === "object" ? Reflect.get(e, k) : undefined;

/**
 * What a refusal leads to, from the error's code and, for an API error, its stable code (the caller
 * reads it with `stableErrorCode` from `@academorix/api`; passed in so this file stays pure).
 */
export function refusalRoute(e: unknown, stable?: string): RefusalRoute {
  const code = fieldOf(e, "code");
  if (code === "second_factor_required" || stable === "step_up_required") return "confirm";
  if (stable === "step_up_authenticator_required") return "turn_on_factor";
  if (code === "unauthenticated") return "fresh_sign_in";
  return null;
}

/** The person closed "Confirm it's you": nothing to say, the action simply did not happen. */
export class ConfirmDeclined extends Error {
  constructor() {
    super("confirm declined");
    this.name = "ConfirmDeclined";
  }
}

export const isConfirmDeclined = (e: unknown): boolean => e instanceof ConfirmDeclined;

/**
 * Run `action`; if identity refused it for want of a proved factor and a code can prove one, ask
 * (`confirm` resolves true once the server accepted the code) and run it ONCE more. A second
 * refusal, or any other error, is the caller's to show; a closed dialog is `ConfirmDeclined`.
 */
export async function confirmThenRetry<T>(
  action: () => Promise<T>,
  opts: { route: (e: unknown) => RefusalRoute; confirm: () => Promise<boolean> },
): Promise<T> {
  try {
    return await action();
  } catch (e) {
    if (opts.route(e) !== "confirm") throw e;
    if (!(await opts.confirm())) throw new ConfirmDeclined();
    return action();
  }
}

/**
 * Whether the account has a factor (a passkey or the authenticator app on), from
 * `GET /identity/me/security`; undefined while that answer is not in yet.
 */
export function accountHasFactor(
  s: { passkeys: number; totp: boolean | null | undefined } | null | undefined,
): boolean | undefined {
  if (!s) return undefined;
  return s.passkeys > 0 || s.totp === true;
}

/**
 * The message key for a refusal that is shown as a line (null: not a refusal, or handled). An
 * account with no factor yet confirms with the code emailed to its own address (setting up its
 * first passkey or authenticator needs that, ACA-2769 D1), so its line names that code; while the
 * account's factors are unknown the line stays the general one.
 */
export function refusalKey(
  route: RefusalRoute,
  hasFactor?: boolean,
):
  | "auth.error.secondFactorRequired"
  | "auth.error.confirmWithEmailedCode"
  | "error.code.step_up_authenticator_required"
  | "auth.error.freshSignIn"
  | null {
  if (route === "confirm")
    return hasFactor === false
      ? "auth.error.confirmWithEmailedCode"
      : "auth.error.secondFactorRequired";
  if (route === "turn_on_factor") return "error.code.step_up_authenticator_required";
  if (route === "fresh_sign_in") return "auth.error.freshSignIn";
  return null;
}

export type RefusalKey = NonNullable<ReturnType<typeof refusalKey>>;

/**
 * What the one-time passkey offer after a password sign-in does when making the passkey failed
 * and it was not a closed system prompt (that carries on, ACA-2769 D2). `refusal` is
 * `useConfirmThenRetry().message` of the error.
 *
 *   the person closed "Confirm it's you" → carry on into the console, quietly (declining the
 *                                          confirm declines the offer, as the system prompt does)
 *   identity refused the set-up          → that refusal's line, never a passkey error
 *   anything else                        → the passkey's own reason
 */
export function offerFailure(
  refusal: RefusalKey | "declined" | null,
): { kind: "carry_on" } | { kind: "refusal"; key: RefusalKey } | { kind: "passkey" } {
  if (refusal === "declined") return { kind: "carry_on" };
  if (refusal !== null) return { kind: "refusal", key: refusal };
  return { kind: "passkey" };
}
