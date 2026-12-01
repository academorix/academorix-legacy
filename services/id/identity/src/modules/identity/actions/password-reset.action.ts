import { normalizeEmail, PLATFORM_PASSWORD_MINIMUM } from "@academorix/identity";
import { appMeta } from "encore.dev";
import { api, APIError, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";

import { coded, guard, withCode } from "#lib/errors";
import { clientIp, hit, type RateLimitRule } from "#lib/rate-limit";
import {
  getAuth,
  isTrustedHostname,
  opsOrigin,
  resetPageURLFor,
} from "../services/better-auth.service";
import { signupAttempts } from "../../../infra/cache";
import { failureCode, raceToFloor } from "../functions/equal-timing.function";
import { rememberLocale } from "../services/mailer.service";
import {
  ORGANIZATION_SSO_ONLY,
  ORGANIZATION_SSO_ONLY_MESSAGE,
  passwordMessage,
} from "./password-policy.action";
import { requirePasswordTurnstile } from "../services/turnstile.service";

/*
 * "Forgot password?" — the console's and the mobile app's way back into a password account.
 *
 *   POST /identity/password/forgot   public. Emails a reset link (Better Auth
 *                                    `requestPasswordReset` → `sendResetPassword`). The SAME
 *                                    answer for every address — registered, unknown, or a
 *                                    passwordless account — so it can't be used to find accounts.
 *   POST /identity/password/reset    public. Sets the new password from the link's token
 *                                    (Better Auth `resetPassword`); every other session of the
 *                                    account is signed out.
 *
 * The link opens the sign-in host's `/reset-password` page, or the ops host's when the request's
 * `Origin` is exactly the configured ops origin (`opsOrigin()`); never a caller-supplied address. Rate limits (cache, hashed keys): 10 / hour per IP and 3 / hour per
 * address for requests; 20 / hour per IP for resets. Better Auth's own limiter stays on outside
 * local. Both endpoints carry a credential (token / password) and are `sensitive`.
 *
 * Cloudflare Turnstile (ACA-2952 wave 2, flag `identity.turnstile.passwordForms`, off everywhere):
 * while on, a browser's request (it has an `Origin`, not the Ops origin) carries `turnstileToken`
 * (actions `password-reset` and `password-reset-confirm`), checked after the rate limits and
 * before Better Auth is asked; fail closed (turnstile.ts `requirePasswordTurnstile`). The mobile app
 * sends no `Origin` and is not asked. The refusal never depends on the address.
 */

export const RESET_LIMITS = {
  ip: { bucket: "reset-ip", max: 10, windowMs: 3_600_000 },
  email: { bucket: "reset-email", max: 3, windowMs: 3_600_000 },
  confirmIp: { bucket: "reset-confirm-ip", max: 20, windowMs: 3_600_000 },
} as const satisfies Record<string, RateLimitRule>;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The caller's address for the IP limit; null in `encore test`, where calls carry none. */
function callerIp(): string | null {
  const ip = clientIp();
  return ip === "unknown" && appMeta().environment.type === "test" ? null : ip;
}

interface ForgotPasswordRequest {
  email: string;
  /** The language the request was made in (en | ar) — the email is written in it. */
  locale?: string;
  /** The browser's origin (the ops Worker forwards it): only the configured ops origin counts. */
  origin?: Header<"Origin">;
  /**
   * The Cloudflare Turnstile token (action `password-reset`). Required from a browser while
   * `identity.turnstile.passwordForms` is on; the native apps send none.
   */
  turnstileToken?: string;
}

export interface ForgotPasswordResponse {
  status: "reset_sent";
}

export const forgotPassword = api(
  // Public on purpose: a signed-out user asking for a reset link. Same answer for every address.
  { expose: true, auth: false, method: "POST", path: "/identity/password/forgot", sensitive: true },
  async (req: ForgotPasswordRequest): Promise<ForgotPasswordResponse> =>
    guard(async () => {
      const email = normalizeEmail(req.email ?? "");
      if (!EMAIL.test(email) || email.length > 254)
        throw withCode(
          APIError.invalidArgument("enter a valid email address").withDetails({
            fields: [{ field: "email", message: "Enter a valid email address" }],
          }),
          "identity_enter_valid_email_address",
        );
      // The caller's address keys the rate limit only; it is never sent to Cloudflare (ACA-2981).
      const ip = callerIp();
      if (ip) await hit(signupAttempts, RESET_LIMITS.ip, ip);
      await hit(signupAttempts, RESET_LIMITS.email, email);
      // ACA-2952 wave 2: after the limits (a refused bot still counts), before any address work.
      await requirePasswordTurnstile({
        token: req.turnstileToken,
        action: "password-reset",
        origin: req.origin,
        opsOrigin: opsOrigin(),
        hostAllowed: isTrustedHostname,
      });
      if (req.locale) rememberLocale(email, req.locale);
      // Better Auth answers `{ status: true }` for an unknown address too and only emails a user that exists; delivery
      // failures are swallowed by the mailer. The email is raced against the shared floor (equal-timing.ts, ACA-1042),
      // so an address with an account and one without answer at the same time whatever the mail provider's speed.
      const started = Date.now();
      const work = getAuth()
        .api.requestPasswordReset({
          body: { email, redirectTo: resetPageURLFor(req.origin) },
        })
        .catch((e: unknown) => {
          // Never surface a difference between addresses; log a value-free code only.
          warn("password reset request failed", {
            code: failureCode(e),
            emailDomain: email.split("@")[1] ?? "",
          });
        });
      await raceToFloor(work, started);
      return { status: "reset_sent" };
    }),
);

interface ResetPasswordRequest {
  /** From the emailed link (`/reset-password?token=…`). */
  token: string;
  newPassword: string;
  /**
   * The Cloudflare Turnstile token (action `password-reset-confirm`). Required from a browser
   * while `identity.turnstile.passwordForms` is on.
   */
  turnstileToken?: string;
  /** The browser's origin: a request with one is asked for the token (the Ops origin is not). */
  origin?: Header<"Origin">;
}

export interface ResetPasswordResponse {
  status: "password_reset";
}

export const resetPassword = api(
  // Public on purpose: the holder of a valid reset token, signed out by definition.
  { expose: true, auth: false, method: "POST", path: "/identity/password/reset", sensitive: true },
  async (req: ResetPasswordRequest): Promise<ResetPasswordResponse> =>
    guard(async () => {
      const token = (req.token ?? "").trim();
      const password = req.newPassword ?? "";
      if (!token || token.length > 512)
        throw coded.invalidArgument(
          "identity_this_reset_link_is_invalid",
          "this reset link is invalid or has expired",
        );
      // The Platform Minimum's length floor here; the rest of the rule (the account's strictest
      // academy minimum, the common list, the breach check) is Better Auth's password-policy hook,
      // which runs before the token is consumed.
      if (password.length < PLATFORM_PASSWORD_MINIMUM.minLength || password.length > 128)
        throw withCode(
          APIError.invalidArgument("use 8 to 128 characters").withDetails({
            fields: [
              {
                field: "newPassword",
                message: `Use at least ${PLATFORM_PASSWORD_MINIMUM.minLength} characters`,
              },
            ],
          }),
          "identity_use_8_to_128_characters",
        );
      // The caller's address keys the rate limit only; it is never sent to Cloudflare (ACA-2981).
      const ip = callerIp();
      if (ip) await hit(signupAttempts, RESET_LIMITS.confirmIp, ip);
      // ACA-2952 wave 2: after the limit, before the token is looked at.
      await requirePasswordTurnstile({
        token: req.turnstileToken,
        action: "password-reset-confirm",
        origin: req.origin,
        opsOrigin: opsOrigin(),
        hostAllowed: isTrustedHostname,
      });
      try {
        await getAuth().api.resetPassword({ body: { token, newPassword: password } });
      } catch (e) {
        const x = e as { body?: { code?: string }; message?: string };
        const code = String(x?.body?.code ?? x?.message ?? "");
        // A member of an organization that requires single sign-on (password-policy.ts).
        if (code === ORGANIZATION_SSO_ONLY)
          throw coded.failedPrecondition(
            "identity_organization_signs_in_with_sso",
            ORGANIZATION_SSO_ONLY_MESSAGE,
          );
        if (code.includes("PASSWORD")) {
          const message = passwordMessage(e) ?? "Choose a stronger password";
          throw withCode(
            APIError.invalidArgument(message).withDetails({
              fields: [{ field: "newPassword", message }],
            }),
            "identity_invalid_argument",
          );
        }
        throw coded.invalidArgument(
          "identity_this_reset_link_is_invalid",
          "this reset link is invalid or has expired",
        );
      }
      return { status: "password_reset" };
    }),
);
