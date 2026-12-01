/*
 * Cloudflare Turnstile on password sign-in and password reset (ACA-2952 wave 2), the pure part: no
 * Encore import, so the plain vitest file (password-turnstile-rule.test.ts) covers every decision.
 * The Encore side (the flag, the secret, the siteverify call, the coded refusals) is turnstile.ts.
 *
 * Where (the forms the console renders the widget on):
 *  - password sign-in: Better Auth `/sign-in/email` (`POST /auth/sign-in/email`), action `password-sign-in`;
 *  - the reset request: `POST /identity/password/forgot` and Better Auth's own `/request-password-reset`
 *    and `/forget-password`, action `password-reset`;
 *  - the reset confirm: `POST /identity/password/reset` and Better Auth's `/reset-password`, action
 *    `password-reset-confirm`.
 *
 * Switch: the global capability flag `identity.turnstile.passwordForms`, OFF in every environment
 * (inert) until the CTO has applied the widget (infra/cloudflare) and the owner has placed the keys
 * (`TurnstileSecretKey`, `TurnstileSiteKey`; the same two the sign-up check reads). An unreadable
 * flag keeps the last reading, else off: password sign-in never depends on the config service being up
 * (the per-address limits and the lockout still hold), the same choice as the sign-in link (ACA-2430).
 *
 * Who is asked: a request with an `Origin` (a browser always sends one on a POST) that is not the Ops
 * origin. The native apps send none and cannot run the widget; anyone can omit `Origin`, so that is a
 * bypass by design, bounded by the per-address and per-network limits that run first, as for the
 * sign-in link. Ops is passwordless and behind Cloudflare Access (wave 1 f5); its own reset page
 * renders no widget, so its origin is not asked. A call with no request at all (the identity
 * endpoints calling Better Auth after they checked the token themselves) is never asked twice.
 *
 * FAIL CLOSED once asked: a missing token, a token that is too long, a failed check, another form's
 * `action`, a host that is not one of ours, an unreachable Cloudflare or a missing secret all refuse.
 *
 * Never logs or returns the secret or the token. The visitor's IP address never reaches Cloudflare
 * (data minimisation, ACA-2952 / ACA-2981): the check takes no address at all, and the siteverify body
 * is the shared `siteverifyBody` (turnstile-siteverify.ts), the secret and the token only.
 */
import {
  precheck,
  verdictCodes,
  type TurnstileRefusal,
  type TurnstileVerdict,
} from "../../../../../../academorix/assistant/src/modules/ai_consent/functions/public-turnstile-rule";
import { siteverifyBody } from "./turnstile-siteverify";

export type { TurnstileRefusal, TurnstileVerdict };

/** The global capability flag (packages/academorix/api flags.ts), off everywhere. */
export const PASSWORD_TURNSTILE_FLAG = "identity.turnstile.passwordForms";

/** The widget `action` each password form renders with; siteverify echoes it back and it must match. */
export type PasswordTurnstileAction =
  | "password-sign-in"
  | "password-reset"
  | "password-reset-confirm";

export const PASSWORD_TURNSTILE_ACTIONS = [
  "password-sign-in",
  "password-reset",
  "password-reset-confirm",
] as const satisfies readonly PasswordTurnstileAction[];

/** Better Auth's own routes (reachable at `/auth/*`) that are one of these forms. */
export const PASSWORD_TURNSTILE_PATHS: Readonly<Record<string, PasswordTurnstileAction>> = {
  "/sign-in/email": "password-sign-in",
  "/request-password-reset": "password-reset",
  "/forget-password": "password-reset",
  "/reset-password": "password-reset-confirm",
};

/** The form a Better Auth route belongs to, or null for any other route. */
export function passwordTurnstileActionFor(path: string): PasswordTurnstileAction | null {
  return Object.hasOwn(PASSWORD_TURNSTILE_PATHS, path) ? PASSWORD_TURNSTILE_PATHS[path]! : null;
}

/** Whether a request is asked for a token: it has an `Origin`, and it is not the Ops origin. */
export function passwordFormAsked(input: {
  origin: string | null | undefined;
  opsOrigin: string | null | undefined;
}): boolean {
  const origin = (input.origin ?? "").trim();
  if (!origin) return false;
  const ops = (input.opsOrigin ?? "").trim();
  return !(ops && origin === ops);
}

/**
 * The switch as read. The flag store's answer when it gave one; when it could not be read, the last
 * reading, and with none yet, off (sign-in never waits on the config service).
 */
export function passwordEnforcementFrom(
  read: { on: boolean } | "unreadable",
  lastKnown: boolean | null,
): boolean {
  if (read === "unreadable") return lastKnown === true;
  return read.on === true;
}

/** Cloudflare's answer judged for a password form: null when it passed, else the refusal. */
export function judgePasswordVerdict(
  verdict: TurnstileVerdict | null | undefined,
  action: PasswordTurnstileAction,
  hostAllowed: (hostname: string) => boolean,
): TurnstileRefusal | null {
  if (!verdict || typeof verdict !== "object" || verdict.success !== true) return "failed";
  // Minted for this very form, on one of our own hosts: a token from another form or another
  // site's page is not a pass.
  if (verdict.action !== action) return "failed";
  if (typeof verdict.hostname !== "string" || !verdict.hostname) return "failed";
  return hostAllowed(verdict.hostname.trim().toLowerCase()) ? null : "failed";
}

export type PasswordTurnstileDecision =
  /** Nothing was asked: the switch is off, or the request is not a browser's. */
  | { result: "skipped" }
  | { result: "passed" }
  | { result: "refused"; refusal: TurnstileRefusal; codes: string[]; reason: string };

/**
 * The whole check, with Cloudflare passed in (`verify` posts the siteverify form and throws when
 * Cloudflare can't be reached or answers non-2xx). The form is `siteverifyBody({ secret, token })`:
 * no address is taken, so none can be sent. Never throws.
 */
export async function decidePasswordTurnstile(input: {
  enforced: boolean;
  asked: boolean;
  token: unknown;
  secret: string | null | undefined;
  action: PasswordTurnstileAction;
  hostAllowed: (hostname: string) => boolean;
  verify: (body: URLSearchParams) => Promise<TurnstileVerdict>;
}): Promise<PasswordTurnstileDecision> {
  if (!input.enforced || !input.asked) return { result: "skipped" };
  const pre = precheck({ token: input.token, secret: input.secret });
  if ("refusal" in pre)
    return {
      result: "refused",
      refusal: pre.refusal,
      codes: [],
      reason: pre.refusal === "unavailable" ? "secret_unset" : "token",
    };
  let verdict: TurnstileVerdict;
  try {
    verdict = await input.verify(siteverifyBody({ secret: pre.secret, token: pre.token }));
  } catch {
    return { result: "refused", refusal: "unavailable", codes: [], reason: "unreachable" };
  }
  const judged = judgePasswordVerdict(verdict, input.action, input.hostAllowed);
  if (judged)
    return { result: "refused", refusal: judged, codes: verdictCodes(verdict), reason: "verdict" };
  return { result: "passed" };
}
