/*
 * A factor change identity refused for this session (ACA-2432), and what the page does about it.
 * Identity's factor-bound guard covers accounts with no password (they sign in by link, SSO, UAE
 * PASS or a social account, so a later sign-in never asks for their authenticator) and operators:
 * once the account has a factor, turning it off, new backup codes or adding / removing a passkey
 * needs a session that proved one.
 *
 *   second_factor_required                     → "Confirm it's you" (the shared second step: a
 *                                                passkey from a press, a code, or "Use another
 *                                                way", the emailed code among them; each a step-up
 *                                                that marks this session), then the same action
 *                                                once more. A passkey-only account confirms there
 *                                                too (ACA-2901): it is no longer sent to sign in.
 *   unauthenticated (SESSION_NOT_FRESH)        → a line: sign in again first
 *
 * Pure, so the refusal → confirm → retry order is tested without React.
 */

export type RefusalRoute = "confirm" | "passkey_sign_in" | "fresh_sign_in" | null;

/** The account's factors, as `GET /identity/me/security` answers them. */
export interface FactorsLike {
  totp: boolean;
  passkeys: number;
}

const codeOf = (e: unknown): unknown =>
  e !== null && typeof e === "object" ? (e as { code?: unknown }).code : undefined;

/** What a refusal leads to, from the identity error's code (the factors no longer change it). */
export function refusalRoute(e: unknown, _factors?: FactorsLike | null): RefusalRoute {
  const code = codeOf(e);
  if (code === "unauthenticated") return "fresh_sign_in";
  if (code !== "second_factor_required") return null;
  // Every account confirms in the dialog: it names each way the account has (from the server, the
  // factors the server gave the dialog) and always the emailed code, whose answer is the server's
  // (ACA-2901). The factors are no longer needed to pick the route.
  return "confirm";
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

/** The message key for a refusal that is shown as a line (null: not a refusal, or handled). */
export function refusalKey(
  route: RefusalRoute,
):
  | "auth.error.secondFactorRequired"
  | "auth.error.secondFactorPasskey"
  | "auth.error.freshSignIn"
  | null {
  if (route === "confirm") return "auth.error.secondFactorRequired";
  if (route === "passkey_sign_in") return "auth.error.secondFactorPasskey";
  if (route === "fresh_sign_in") return "auth.error.freshSignIn";
  return null;
}
