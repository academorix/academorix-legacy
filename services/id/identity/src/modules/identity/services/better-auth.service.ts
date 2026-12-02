import { fragmentLink } from "@academorix/domain";
import type * as BetterAuthInfra from "@better-auth/infra";
import { passkey } from "@better-auth/passkey";
import { ACADEMORIX_AUTH_SERVER } from "@academorix/identity/server";
import { toPublicId, uuidv7 } from "@academorix/db";
import { betterAuth } from "better-auth";
import { APIError as AuthAPIError, getSessionFromCtx } from "better-auth/api";
import { bearer, genericOAuth, jwt, magicLink, phoneNumber, twoFactor } from "better-auth/plugins";
import { appMeta } from "encore.dev";
import { info, warn } from "encore.dev/log";
import type { IntKeyspace } from "encore.dev/storage/cache";
import { Pool } from "pg";

import { ALL_SITE_APEXES, envConfig } from "#lib/env-config";
import { lazyRequire } from "#lib/lazy-require";
import type { RateLimitKey, RateLimitRule } from "#lib/rate-limit";
import { isSiteHost } from "#lib/site-hosts";
import { fakeProviders } from "#lib/provider-mode";
import {
  authRateLimitStorage,
  CLIENT_IP_HEADER,
  emailRateLimitPlugin,
  PHONE_PASSWORD_RESET_PATHS,
  capPhoneSend,
  capPhoneSendGlobal,
  type PhoneSendUserLimits,
} from "./auth-rate-limit.service";
import { phoneSendUserAttempts, signupAttempts } from "../../../infra/cache";
import {
  SIGNUP_CLOSED_MESSAGE,
  accountExists,
  signupAllowed,
  verifiedAccountExists,
} from "../../signup/services/signup-gate.service";
import { db } from "../../../infra/database";
import { recordAccountChange } from "../actions/account-change";
import { failureCode, raceToFloor } from "../functions/equal-timing.function";
import { activatePendingMemberships } from "./membership-store.service";
import {
  bindLinkToBrowser,
  MAGIC_LINK_TTL_SECONDS,
  markLinkBrowser,
} from "./one-time-link-browser.service";
import { pendingLocaleOf, RESET_PASSWORD_TTL_SECONDS, sendAuthEmail } from "./mailer.service";
import { memberRecoveryAfterSignIn } from "../actions/member-recovery";
import { mintAppleClientSecret } from "../functions/apple-client-secret.function";
import {
  appleSignInKey,
  authSecret,
  dashApiKey,
  isLocal,
  socialSecrets,
  twilioVerify,
  uaePassCredentials,
} from "./secrets.service";
import { uaePassOAuth, uaePassRequestPlugin } from "./uae-pass.service";
import { recordUaePassProfile } from "../actions/uae-pass-verification.action";
import { checkPhoneCode, isE164, startPhoneCode } from "./phone-verify.service";
import { phoneCodeLengthPlugin } from "../functions/phone-code-length-plugin.function";
import { isOperatorCached } from "../actions/impersonation.action";
import { revokeTokensBefore } from "../actions/token-revocation";
import { passwordPolicyPlugin } from "../actions/password-policy.action";
import { asSecondFactor, secondFactorForPath } from "../functions/second-factor.function";
import { assertNoTrustedOriginsEnv } from "../functions/trusted-origins-env.function";
import { readAppLinksInFragment } from "../actions/app-link-flag";
import { authCookieOptions } from "../actions/auth-cookies";
import { signInMethodFor } from "../../sign_in/functions/sign-in-method.function";
import {
  markAppSession,
  noteSignIn,
  sessionClientOf,
} from "../../sign_in/services/sign-in-alert.service";
import { noteSignInCountry } from "../actions/sign-in-country";
import { signInLockoutPlugin } from "../../sign_in/services/sign-in-lockout.service";
import { siteOriginGuardPlugin } from "../functions/site-origin-guard.function";
import { workspaceHostGuardPlugin } from "./workspace-host-guard.service";
import {
  APP_SCHEME_ORIGIN,
  authTrustedOrigins,
  isUnlistedSignInUrl,
  trustedOriginsFor,
} from "../../sign_in/functions/sign-in-hosts.function";
import { consoleHandoffPlugin } from "../../console/services/console-handoff-redeem.service";
import { devSeedSignInPlugin } from "../../../database/seeders/dev-seed-sign-in.seeder";
import { testEnvAllowed } from "#lib/test-env-only";
import { desktopWindowGuardPlugin } from "../actions/desktop-window-guard";
import { operatorSignInPlugin } from "../../operator/services/operator-sign-in.service";
import { memberFactorGuardPlugin } from "../actions/member-factor-guard";
import { ssoRedeemPlugin } from "../../sso/functions/sso-redeem.function";
import { securityHooksPlugin } from "../../security/functions/security-hooks.function";
import { FACTOR_LOCKOUT, TOTP_POLICY } from "../actions/backup-code-rule";
import { backupCodesPlugin } from "../actions/backup-codes-plugin";
import { trustedDevicePlugin } from "../actions/trusted-device-plugin";
import { dropStaleTotpSetUp } from "../actions/operator-recovery-store";
import { sessionLockPlugin } from "../../session_lock/functions/session-lock-plugin.function";
import { recordSecurityEvent } from "../../security/services/security-events-store.service";
import { refuseDeletedAccount } from "../../account/services/account-deleted-check.service";
import { enforceOrganizationSso } from "../actions/org-sso-sign-in";
import { takeNativeMagicLinkSlot, turnstilePlugin, turnstilePolicy } from "./turnstile.service";
import {
  bindCodeToBrowser,
  issueSignInCode,
  markAskingBrowser,
  retireSibling,
  signInCodePlugin,
} from "../../sign_in/services/sign-in-code.service";
import { DISABLED_CODE_PATHS } from "../../sign_in/functions/sign-in-code-rule.function";
import { CHANGE_EMAIL_PATHS } from "../actions/email-change-rule";
import { addressHeld } from "../actions/email-change-store";
import { ACCESS_TOKEN_EXPIRATION } from "../actions/refresh-token-rule";
import {
  claimOwnVerification,
  clearOwnVerification,
  markOwnVerification,
  ownVerificationPlugin,
} from "./unproven-access.service";

/*
 * Better Auth — authentication only. Tenancy, IAM and audit are ours: the organization plugin
 * is deliberately absent. The plan (plugins, secret names, session fields) is typed in
 * @academorix/identity/server; this file is its runtime.
 *
 *   session.activeTenantId  written ONLY by POST /identity/switch-tenant after a membership check
 *   user.personId           the cross-academy person (per_…)
 */

// Better Auth reads BETTER_AUTH_TRUSTED_ORIGINS by itself in every environment: outside a local run
// the service refuses to start while it is set (the origins come from code only; F72).
assertNoTrustedOriginsEnv(process.env, isLocal());

// The trusted origins (and the local dev servers) and the hosts that may sign in live in sign-in-hosts.ts (lead F45), which
// the site-origin guard reads too; re-exported here for the callers that import them from here.
export { APP_SCHEME_ORIGIN, authTrustedOrigins, trustedOriginsFor };

// The dashboard plugin is only built where BetterAuthApiKey is set, so its package loads then (ACA-2096).
const loadInfra = lazyRequire<typeof BetterAuthInfra>("@better-auth/infra");

/** The callbackURL the app asks for; its magic link is then the app link below, not the API's. */
export const APP_MAGIC_LINK_CALLBACK = "academorix://magic-link";

/**
 * The link a magic-link email carries. A request from the app (its callbackURL) gets the
 * universal / app link `https://<site>/auth/magic#token=…` (ACA-2952): the phone opens the app, which
 * completes the sign-in with its bearer (`GET /auth/magic-link/verify`, no browser cookie).
 * Without the app installed the site's page explains it. Everyone else keeps Better Auth's link.
 */
export function magicLinkURL(
  input: { url: string; token: string },
  siteUrl: string,
  /** `identity.appLinksInFragment` (app-link-flag.ts): off keeps `?token=` for app builds before ACA-2952. */
  inFragment = true,
): string {
  let callback: string | null = null;
  try {
    callback = new URL(input.url).searchParams.get("callbackURL");
  } catch {
    return input.url;
  }
  if (callback !== APP_MAGIC_LINK_CALLBACK) return input.url;
  // ACA-2952: the token in the fragment; the site page and the app read it from there. Behind
  // `identity.appLinksInFragment` (an older app build reads only the query).
  if (inFragment) return fragmentLink(siteUrl, "/auth/magic", { token: input.token });
  const link = new URL("/auth/magic", siteUrl);
  link.searchParams.set("token", input.token);
  return link.toString();
}

/** Whether `url` is an absolute http(s) URL on a trusted origin (`https://*.x` wildcards too). */
export function isTrustedCallbackURL(url: string): boolean {
  return isTrustedUrlFor(url, authTrustedOrigins(), envConfig().untrustedHosts);
}

/**
 * `isTrustedCallbackURL` for given origins (pure). `denied`: hosts (and everything under them,
 * env-config `untrustedHosts`) refused BEFORE any wildcard is tried: on staging-aws the internal
 * `360.` and `pitch.` sites sit inside `https://*.academorix.online` but are not academy hosts.
 */
export function isTrustedUrlFor(
  url: string,
  origins: readonly string[],
  denied: readonly string[],
): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return false;
  // An academy website is public, academy-written content under our domain: never a place a
  // sign-in may land, even though `https://*.academorix.com` is trusted (ADR-0021 §4).
  if (isSiteHost(u.hostname, ALL_SITE_APEXES)) return false;
  if (isSiteHost(u.hostname, denied)) return false;
  // A wildcard names the academy hosts only (sign-in-hosts.ts): any other host under it is refused.
  if (isUnlistedSignInUrl(url, origins)) return false;
  return origins.some((o) => {
    const star = o.indexOf("://*.");
    if (star < 0) return u.origin === o;
    const scheme = o.slice(0, star);
    const suffix = o.slice(star + 4); // ".academorix.app"
    return u.protocol === `${scheme}:` && u.hostname.endsWith(suffix) && !u.port;
  });
}

/**
 * Is `hostname` one of our own hosts (a Turnstile verdict names the host the widget ran on)? The
 * same rule as a callback URL: a trusted origin, never an academy website or a denied host. A local
 * run also takes bare `localhost`.
 */
export function isTrustedHostname(hostname: string): boolean {
  if (isLocal() && (hostname === "localhost" || hostname === "127.0.0.1")) return true;
  return isTrustedCallbackURL(`https://${hostname}`);
}

/** The password-reset page on the sign-in host (ADR 0014 §1: `auth.` in production). */
export function resetPageURL(): string {
  const url = new URL("/reset-password", envConfig().authUrl).toString();
  if (!isTrustedCallbackURL(url)) throw new Error("the sign-in origin is not a trusted origin");
  return url;
}

/**
 * The ops console's origin (ADR 0014: `ops.` host, own operator session), per environment
 * (env-config `opsUrl`; "" in a preview, which has no ops console). The only origin besides the
 * sign-in host a reset link may open on; everything else gets the sign-in host's page.
 */
export function opsOrigin(): string {
  return envConfig().opsUrl;
}

/**
 * The reset page for a request that came from `origin` (the browser's `Origin` header): the ops
 * host's own `/reset-password` when it is exactly the configured ops origin, else the sign-in
 * host's page. An unknown origin never reaches an email.
 */
export function resetPageURLFor(origin: string | null | undefined): string {
  if (origin && origin === opsOrigin()) {
    const url = new URL("/reset-password", origin).toString();
    if (isTrustedCallbackURL(url)) return url;
  }
  return resetPageURL();
}

/** The iOS / Android app id (apps/academorix/mobile app.json); native Apple ID tokens carry it as `aud`. */
export const APP_BUNDLE_ID = "app.academorix.mobile";

// Google: the app's native SDK asks for an ID token for the WEB client id (`webClientId`), so the
// existing clientId is already the audience; the iOS / Android client ids never reach the server.
// disableImplicitSignUp: a social sign-in never creates an account (sign-up and its academy are their own flow).
function socialProviders() {
  const s = socialSecrets();
  const out: Record<
    string,
    {
      clientId: string;
      clientSecret: string;
      disableImplicitSignUp: true;
      audience?: string[];
    }
  > = {};
  const ids = envConfig().signIn;
  if (s.google && ids.google)
    out.google = { clientId: ids.google, clientSecret: s.google, disableImplicitSignUp: true };
  // Prefer the JWT minted from the .p8 key; a hand-made AppleClientSecret is the fallback.
  // shortcut: minted once per process (Better Auth takes a string) and valid 150 days; a process
  // that lives longer than that needs a timed re-mint.
  const appleKey = appleSignInKey();
  const appleSecret = appleKey && ids.apple ? mintAppleClientSecret(appleKey, ids.apple) : s.apple;
  if (appleSecret && ids.apple)
    out.apple = {
      clientId: ids.apple,
      clientSecret: appleSecret,
      disableImplicitSignUp: true,
      // Native Sign in with Apple (the iOS app) mints ID tokens for the bundle id; the web
      // flow's are for the Services ID. Both are accepted as the token audience.
      audience: [ids.apple, APP_BUNDLE_ID],
    };
  if (s.microsoft && ids.microsoft)
    out.microsoft = {
      clientId: ids.microsoft,
      clientSecret: s.microsoft,
      disableImplicitSignUp: true,
    };
  return out;
}

/** The providers that are fully configured (id + secret): what the sign-in screen may offer. */
export function enabledSocialProviders(): ("google" | "apple" | "microsoft" | "uaepass")[] {
  const out = Object.keys(socialProviders()) as ("google" | "apple" | "microsoft" | "uaepass")[];
  // UAE PASS is a generic-OAuth provider (backlog 16.4); on where both its secrets are set.
  if (uaePassOAuth(uaePassCredentials())) out.push("uaepass");
  return out;
}

/** Twilio Verify as the phone plugin uses it (phone-verify.ts); a test passes its own. */
export interface PhoneCodes {
  start(to: string): Promise<void>;
  check(to: string, code: string): Promise<boolean>;
}

const TWILIO_PHONE_CODES: PhoneCodes = {
  start: (to) => startPhoneCode(to),
  check: (to, code) => checkPhoneCode(to, code),
};

/**
 * `limits`: Better Auth's per-network limiter, the per-address limits, the per-user send-otp caps and the per-account lockout. On everywhere but
 * local and test; a test passes `true` to run requests through the limits exactly as deployed (createAuthForTest).
 */
/**
 * Tests only: the per-user send-otp cap on another counter (a failing cache) or other limits (ACA-2221), and the
 * platform-wide hourly ceiling under another rule (ACA-2225).
 */
export interface PhoneSendCapOverride {
  counter?: IntKeyspace<RateLimitKey>;
  limits?: PhoneSendUserLimits;
  global?: RateLimitRule;
}

function create(
  opts: { limits?: boolean; phoneCodes?: PhoneCodes; phoneSend?: PhoneSendCapOverride } = {},
) {
  const limits = opts.limits ?? !isLocal();
  const dashKey = dashApiKey();
  const plan = ACADEMORIX_AUTH_SERVER;
  const baseURL = envConfig().apiBaseUrl;
  return betterAuth({
    appName: "Academorix",
    baseURL,
    basePath: plan.basePath,
    secret: authSecret(),
    database: new Pool({ connectionString: db.connectionString, max: 5 }),
    trustedOrigins: authTrustedOrigins(),
    // ACA-2197: the phone-number password reset is off (no client uses it; reset is by email, password-reset.ts).
    // ACA-2246: of the email-code plugin only the sign-in route is wanted (identity/sign-in-code.ts).
    // ACA-2771: an address changes only through identity's own endpoints (email-change.ts).
    disabledPaths: [...PHONE_PASSWORD_RESET_PATHS, ...DISABLED_CODE_PATHS, ...CHANGE_EMAIL_PATHS],
    emailAndPassword: {
      enabled: plan.emailAndPassword.enabled,
      // The Platform Minimum's length bounds; the rest of the rule (common list, breach check,
      // a member's stricter academy minimum) is the password-policy plugin below.
      minPasswordLength: plan.emailAndPassword.minPasswordLength,
      maxPasswordLength: plan.emailAndPassword.maxPasswordLength,
      requireEmailVerification: plan.emailAndPassword.requireEmailVerification,
      // "Forgot password?" (identity/password-reset.ts). The emailed link opens the console's
      // reset page with the token — always the console (envConfig().consoleUrl), a trusted
      // origin — never a caller-supplied address. The link is a credential: never logged.
      resetPasswordTokenExpiresIn: RESET_PASSWORD_TTL_SECONDS,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, token, url: betterAuthUrl }) => {
        // The requested page (`callbackURL`) counts only when it is the ops host's own origin;
        // anything else falls back to the sign-in host's page.
        let requestedOrigin: string | null = null;
        try {
          const cb = new URL(betterAuthUrl).searchParams.get("callbackURL");
          requestedOrigin = cb ? new URL(cb).origin : null;
        } catch {
          requestedOrigin = null;
        }
        // The ops host's page is for operators: an account that isn't on the roster gets the
        // sign-in host's page even when the request asked for ops.
        const onOps =
          requestedOrigin !== null && (await isOperatorCached(toPublicId("user", user.id)));
        // ACA-2952: the token rides in the fragment (`#token=`), never the path or query.
        const url = fragmentLink(resetPageURLFor(onOps ? requestedOrigin : null), "", { token });
        await sendAuthEmail({ to: user.email, kind: "reset_password", url });
      },
      // Security alert: the reset link was used. The mailer swallows delivery failures, so the
      // reset itself never fails on email.
      onPasswordReset: async ({ user }) => {
        // ACA-2919: every token issued before the reset is refused within 5 s, a JWT included. Better
        // Auth has already deleted the session rows (`revokeSessionsOnPasswordReset`), and a JWT
        // dies with its session in the authHandler, so a stamp that can't be written is logged
        // rather than failing a reset whose link is already spent.
        await revokeTokensBefore({
          userId: toPublicId("user", user.id),
          cause: "password_reset",
        }).catch((e: unknown) =>
          warn("revoked-before stamp not written after a password reset", {
            error: e instanceof Error ? e.name : "error",
          }),
        );
        // A completed reset proves the mailbox (the link was mailed there), so it verifies an
        // unverified address with its own mark: the password just chosen survives the
        // unproven-access trigger. Without this an invitee who reset before their first sign-in
        // link lost that password when the link verified the address (review B, ACA-2430).
        // Every earlier session is already revoked (`revokeSessionsOnPasswordReset`).
        if (!user.emailVerified) {
          await markOwnVerification(user.id);
          await db.exec`
            UPDATE "user" SET "emailVerified" = true, "updatedAt" = now()
             WHERE id = ${user.id} AND "emailVerified" = false`;
          // Plain SQL skips the user.update.after hook: release memberships waiting on the
          // verification now, not at the hourly reconcile.
          await activatePendingMemberships(toPublicId("user", user.id));
        }
        // ACA-2772: told through the one account-event table (account-change.ts): the security
        // event, the audit lines, the security email (the change, time, device, place and "This
        // wasn't me"), the push and the operator trail. A reset link works once: keyed by the minute.
        await recordAccountChange({
          event: "password.changed",
          userUuid: user.id,
          dedupe: `reset:${Math.floor(Date.now() / 60_000)}`,
          details: { via: "reset-password" },
        });
      },
    },
    // Self-serve sign-up (POST /signup/account): the verification email is sent on sign-up;
    // opening its link verifies the address, signs the browser in and redirects to the
    // console's callbackURL (a trusted origin). The link is a credential — never logged.
    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: true,
      expiresIn: 24 * 60 * 60,
      // Only a click from the browser that made the credential (its nonce cookie) keeps the
      // password chosen at sign-up; any other click on a verification link, from another device or
      // for a link a stranger's sign-up or an operator's resend caused to be mailed, verifies
      // WITHOUT the password: the database purges it (identity/unproven-access.ts, migrations
      // 33 + 34). The mark is cleared when the verification ends (here, and by the plugin below).
      beforeEmailVerification: async (user, request) => {
        await claimOwnVerification(user.id, request);
      },
      afterEmailVerification: async (user) => {
        await clearOwnVerification(user.id);
      },
      sendVerificationEmail: async ({ user, url }) => {
        const firstName = user.name.trim().split(/\s+/)[0] || null;
        await sendAuthEmail({ to: user.email, kind: "verify_email", url, firstName });
      },
    },
    databaseHooks: {
      // The account's email language: the sign-up's (identity/signup.ts `rememberLocale`).
      user: {
        create: {
          before: async (user) => {
            // The sign-up gate (identity/signup-gate.ts): while sign-up is closed (invite-only: the Ops
            // setting `signup.inviteOnly`, ACA-2135) no new account from any route (email sign-up,
            // magic link, social, UAE PASS). Open, anyone may; an invite works either way.
            if (!(await signupAllowed()))
              throw new AuthAPIError("FORBIDDEN", { message: SIGNUP_CLOSED_MESSAGE });
            // ACA-2771: an address held for another account's undo (email-change-store.ts) is never
            // a new account's: answered as an existing account, so sign-up mails its reminder to that
            // address and the caller learns nothing more than for any taken address.
            if (await addressHeld(user.email))
              throw new AuthAPIError("UNPROCESSABLE_ENTITY", {
                code: "USER_ALREADY_EXISTS",
                message: "User already exists. Use another email.",
              });
            return { data: { ...user, locale: pendingLocaleOf(user.email) } };
          },
        },
        // The address was proven (verification link, magic link): release the invites held back.
        // The credential and sessions from before an OTHER-route proof are purged by the
        // database (migration 33's trigger), not here: this hook never sees the old value.
        update: {
          after: async (user) => {
            if (user?.emailVerified) await activatePendingMemberships(toPublicId("user", user.id));
          },
        },
      },
      // New-sign-in security alert (identity/sign-in-alert.ts): hashed device label only.
      // Account deletion: refuse sign-in for users who requested deletion.
      session: {
        create: {
          // The second factor this sign-in completed, from the endpoint creating the session
          // (identity/second-factor.ts). Always overwritten, so a session re-issued by another
          // endpoint (2FA enable / disable) never inherits one; the Operator Console needs it.
          before: async (session, ctx) => {
            // Refuse sign-in if the user requested account deletion
            await refuseDeletedAccount(session.userId);
            // An organization that requires single sign-on: for its members every session create
            // is refused but its single sign-on, the owners' break-glass passkey (recorded, audited,
            // alerted) and a derived create whose prior session is live (org-sso-rule.ts).
            await enforceOrganizationSso(session.userId, ctx);
            const secondFactor = secondFactorForPath(ctx?.path);
            return {
              // secondFactorAt: a sign-in with a factor counts as a fresh one (platform/service-kit/step-up.ts).
              // signInMethod: how it was made, for a realm's required methods (sign-in-method.ts).
              data: {
                ...session,
                secondFactor,
                secondFactorAt: secondFactor ? new Date() : null,
                signInMethod: signInMethodFor(ctx),
              },
            };
          },
          after: async (session, ctx) => {
            // The phone app's sessions are marked as such on the row (desktop-sign-in.ts reads it).
            await markAppSession({ id: session.id }, sessionClientOf(session.userAgent));
            await noteSignIn(session);
            // ACA-2772: a sign-in from a country the account was never seen in (edge country only).
            await noteSignInCountry(session);
            // A sign-in with the typed code retires the address's links (a link sign-in retires nothing).
            await retireSibling(session.userId, ctx?.path);
            // ACA-2707 D4: the next sign-in after an approved operator recovery (and any operator's
            // new session) drops an authenticator set-up started and never confirmed, so a first code
            // can only turn on one made in this session, with its backup codes. Not for the session an
            // authenticator's own first code makes: that IS the set-up being turned on. A failure here
            // leaves the set-up in place; its first code then still ends with new codes
            // (backup-codes-plugin.ts), so it never blocks the sign-in.
            if (ctx?.path !== "/two-factor/verify-totp")
              await dropStaleTotpSetUp(session.userId, session.createdAt).catch((e: unknown) =>
                warn("stale authenticator set-up not dropped", {
                  error: e instanceof Error ? e.name : "error",
                }),
              );
            // ACA-2768: with a member recovery waiting, a sign-in that proved a factor stops it and
            // a matching fresh UAE PASS sign-in completes it (member-recovery.ts; never throws).
            await memberRecoveryAfterSignIn(session, ctx?.path);
            // Sign-in by realm, step f: how the session was made (sign-in-method.ts).
            await recordSecurityEvent({
              action: "sign_in.succeeded",
              actorId: toPublicId("user", session.userId),
              details: {
                method: (session as { signInMethod?: string | null }).signInMethod ?? "other",
              },
            });
          },
        },
      },
    },
    session: {
      expiresIn: plan.session.expiresIn,
      updateAge: plan.session.updateAge,
      additionalFields: {
        activeTenantId: { type: "string", required: false, input: false },
        // Support access (spec 046): set only by POST /internal/identity/impersonate.
        impersonationId: { type: "string", required: false, input: false },
        // Spec 044 / 046: stamped by the session create hook above, never input.
        secondFactor: { type: "string", required: false, input: false },
        // Row 7.10: also set by POST /identity/me/step-up (step-up.ts), never input.
        secondFactorAt: { type: "date", required: false, input: false },
        // Sign-in by realm (custom-host-sign-in.ts): the realm a host-bound child session is for,
        // and when it was last used (a realm's idle limit). Never input.
        realmKind: { type: "string", required: false, input: false },
        realmId: { type: "string", required: false, input: false },
        lastActiveAt: { type: "date", required: false, input: false },
        // Sign-in by realm, step e: how the session was made, and the provider's MFA (SSO).
        signInMethod: { type: "string", required: false, input: false },
        providerMfa: { type: "boolean", required: false, input: false },
        // AuthRealmStates F: a single sign-on step-up, set only by sso-step-up.ts, never input.
        ssoStepUpAt: { type: "date", required: false, input: false },
        // Which of our apps the session is (`mobile` / `desktop`, sign-in-alert.ts and
        // desktop-sign-in.ts), and ACA-2783: whether its token was traded for a refresh family
        // (refresh-tokens.ts; then the token itself is refused). Never input.
        client: { type: "string", required: false, input: false },
        refreshBound: { type: "boolean", required: false, input: false },
        // ACA-2769: a role changed since the token was issued; only the rotation answers the
        // session until its token is replaced (session-rotation.ts). Never input.
        rotateDue: { type: "boolean", required: false, input: false },
      },
    },
    user: {
      additionalFields: {
        personId: { type: "string", required: false, input: false },
        locale: { type: "string", required: false, input: false },
      },
    },
    socialProviders: socialProviders(),
    // Explicit linking from a signed-in session (Settings → Security, ADR 0011 §5) may carry a
    // different email: a UAE PASS profile often has a personal one. Sign-in never uses this.
    // `requireLocalEmailVerified` is Better Auth's default, pinned: a provider never links to (and
    // so never verifies) an account whose address was not proven (ACA-2430, unproven-access.ts).
    account: {
      accountLinking: { allowDifferentEmails: true, requireLocalEmailVerified: true },
    },
    // Counted in the shared cache, per client address (auth-rate-limit.ts): Better Auth's
    // default memory store is per instance and would key every caller into one bucket.
    rateLimit: {
      enabled: limits,
      window: plan.rateLimit.window,
      max: plan.rateLimit.max,
      customStorage: authRateLimitStorage(signupAttempts),
    },
    advanced: {
      database: { generateId: () => uuidv7() },
      // Stamped by the /auth/* handler (identity/api.ts); a client-sent value is overwritten.
      ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
      // ADR 0014 §4: production's session cookie is `Domain=academorix.com` (Secure, HttpOnly,
      // Lax, `__Secure-`), shared by `auth.`, `app.` and `<slug>.`; elsewhere it stays host-only.
      // ACA-2766: every environment served over HTTPS (staging included) sets `Secure` and the
      // `__Secure-` prefix explicitly; only a local run and `encore test` don't. Staging's cookie
      // names carry their own prefix (`academorix-staging`), since production's domain-wide
      // cookies reach staging's hosts too (auth-cookies.ts).
      ...authCookieOptions(envConfig()),
    },
    plugins: [
      // ACA-2854: a desktop app's window that posts here itself is told to sign in with the
      // browser (403 SIGN_IN_WITH_BROWSER), before any body is read: never "wrong password".
      desktopWindowGuardPlugin(),
      // ADR-0021 §4: an academy website is never an Origin or a callback of sign-in.
      siteOriginGuardPlugin(),
      // ACA-952 (PL-2): a `<slug>.` host the wildcard admits signs in only once tenancy confirms
      // an academy or organization holds that slug; reserved hosts (`send.`, `bounce.` …) never.
      workspaceHostGuardPlugin(authTrustedOrigins),
      // L.6: per-address limits on the email and phone routes (`rateLimit` above is the per-network one). Before the
      // password policy, so a refused request costs no breach lookup (ACA-2197).
      // The typed code has no per-address rule (CN-7): `signInCodePlugin` counts its tries per browser-bound code.
      emailRateLimitPlugin(signupAttempts, limits),
      // Spec 044: the layered password rule on every route that sets a password.
      passwordPolicyPlugin(),
      // 7.13: per-account lockout after repeated wrong passwords (magic link / passkey still work).
      signInLockoutPlugin(signupAttempts, limits),
      bearer(),
      // Row 4.39: the mobile app's one-time "Open in console" token → a console cookie session.
      consoleHandoffPlugin(),
      // Dev tools "Sign in now" (seed accounts only, behind Cloudflare Access): registered only on a
      // test environment, so production has no such route at all (dev-seed-sign-in.ts).
      ...(testEnvAllowed(appMeta().environment) ? [devSeedSignInPlugin()] : []),
      // Passwordless Ops: email link + code, the enrolment guard (operators), and the factor-bound
      // guard (operators and passwordless accounts). It writes no session's second factor.
      operatorSignInPlugin({
        opsOrigin,
        counter: signupAttempts,
        limits,
        clientIp: (headers) => headers?.get(CLIENT_IP_HEADER)?.trim() || "unknown",
      }),
      // ACA-2437: for every member, once the account has a second factor, adding or removing a passkey and the
      // authenticator routes need a session that proved one (SECOND_FACTOR_REQUIRED until "Confirm it's you").
      // After the operator guard, which judges an operator's enrolment first.
      memberFactorGuardPlugin(),
      ssoRedeemPlugin(),
      securityHooksPlugin(),
      // CTO 27 Nov 2026: a locked session can't change the account (session-lock-plugin.ts).
      sessionLockPlugin(),
      // ACA-2770: the trusted device is identity's own (trusted-device-plugin.ts): Better Auth's
      // `trustDevice` flag is cleared before its two-factor routes run (its trust cookie is never
      // made), and POST /auth/trusted-device/sign-in skips the second step for a device the account
      // trusted, under the realm policy. Before the backup-code plugin, which answers one of those
      // routes itself.
      trustedDevicePlugin(),
      // ACA-2707: backup codes are identity's own and hashed; enrolment on an account that has a
      // factor needs a proved one; enrolment answers carry the new codes (backup-codes-plugin.ts).
      // After the operator and lock guards above, which only refuse.
      backupCodesPlugin(),
      // ACA-2430: Cloudflare Turnstile on the web magic-link request (identity/turnstile.ts), and
      // ACA-2952 wave 2: on password sign-in and Better Auth's own reset routes, from a browser
      // that is not the Ops origin, while `identity.turnstile.passwordForms` is on.
      turnstilePlugin({ hostAllowed: isTrustedHostname, opsOrigin }),
      // Clears the own-verification mark when a /verify-email request ends, even on a refusal.
      ownVerificationPlugin(),
      jwt({
        jwt: {
          // ACA-2783: ten minutes (refresh-token-rule.ts). A bearer app with a refresh family gets a
          // new one per refresh; an older app mints one from its session token as before.
          expirationTime: ACCESS_TOKEN_EXPIRATION,
          definePayload: ({ user, session }) => ({
            name: user.name,
            personId: (user as { personId?: string | null }).personId ?? null,
            activeTenantId: (session as { activeTenantId?: string | null }).activeTenantId ?? null,
            // The session the JWT was minted from: lets switch-tenant (which writes session
            // state) serve the mobile app's JWT. Not a credential — the session token is.
            sid: session.id,
            // A JWT minted from an Impersonation Session stays one (spec 046).
            impersonationId:
              (session as { impersonationId?: string | null }).impersonationId ?? null,
            // The session's second factor (spec 046, 5.3) travels with the token it mints.
            secondFactor: asSecondFactor((session as { secondFactor?: unknown }).secondFactor),
            // ACA-2769: and when it was proved, so lib/step-up.ts judges the phone app's requests
            // as it judges a cookie's; the app mints a new JWT after a step-up.
            secondFactorAt: isoTimeOf(Reflect.get(session, "secondFactorAt")),
            // ACA-2783: minted for a refresh-bound session (auth.ts checks its family is live).
            rot: "refreshBound" in session && session.refreshBound === true,
          }),
        },
      }),
      // rpID is the console's registrable domain, not the API host (baseURL) — see envConfig.
      passkey({ rpName: "Academorix", rpID: envConfig().passkeyRpId }),
      // allowPasswordless lets an account with no password enable, disable or regenerate two-step
      // verification with a session alone. It is on ONLY because operator-sign-in.ts refuses every
      // such account on those routes unless it is on the Ops roster AND the platform flag
      // identity.operatorSignIn is on (verdict SI-3, ON by default with a kill switch; ACA-777, ACA-1976), and then judges an
      // existing factor (a session that proved one) and a fresh session. An account that has a
      // password is still asked for it.
      // ACA-2437: once an account has a factor, member-factor-guard.ts asks every member for a
      // session that proved one before a passkey or authenticator change.
      // ACA-2707: Better Auth makes no backup codes of its own (it would store them encrypted, not
      // hashed): identity keeps them in its own table and answers every backup-code route itself
      // (backup-codes-plugin.ts, below). The lockout is the one backup codes share (backup-code-rule.ts).
      // ACA-2764: the authenticator's codes are pinned (six digits, 30 s, ±1 step: TOTP_POLICY in
      // backup-code-rule.ts; totp-window.test.ts proves the window through the real route).
      twoFactor({
        issuer: "Academorix",
        allowPasswordless: true,
        totpOptions: { period: TOTP_POLICY.period, digits: TOTP_POLICY.digits },
        backupCodeOptions: { customBackupCodesGenerate: () => [] },
        accountLockout: {
          enabled: true,
          maxFailedAttempts: FACTOR_LOCKOUT.maxFailedAttempts,
          durationSeconds: FACTOR_LOCKOUT.durationSeconds,
        },
      }),
      magicLink({
        // The link's browser binding lives exactly as long (identity/one-time-link-browser.ts).
        // F-13 (ACA-2216): the token is stored only as its SHA-256 (`magic-link:<base64url hash>`), so a
        // read of the verification table can't sign anyone in; `isMagicLinkLive` hashes the same way.
        // A link mailed before this shipped (fifteen minutes at most) stops working; the person asks again.
        expiresIn: MAGIC_LINK_TTL_SECONDS,
        storeToken: "hashed",
        sendMagicLink: async ({ email, url, token }, ctx) => {
          // Delivered by notifications (Resend); never logged — the link and the code are
          // credentials. A magic link for a new address also creates the account, already verified.
          const started = Date.now();
          info("magic link requested", { emailDomain: email.split("@")[1] ?? "" });
          // F46 (ACA-2246): a browser's request (it has an Origin; the native app sends none and
          // has no code step) gets its cookie, set for every address before anything is decided,
          // so the answer's cookies say nothing about accounts (identity/sign-in-code.ts).
          const browser =
            ctx?.request && ctx.headers?.get("origin") ? markAskingBrowser(ctx) : null;
          // ACA-2233: the same browser's link cookie (one value per browser, for every address), so the link
          // mailed below works only where it was asked for (identity/one-time-link-browser.ts).
          const linkBrowser =
            ctx?.request && ctx.headers?.get("origin") ? markLinkBrowser(ctx) : null;
          // ACA-1042 (CN-10): everything below does more for an address with an account (a code,
          // a binding, an email) than for one without, so it runs as one piece of work raced
          // against the shared floor (equal-timing.ts): every address answers at the same time
          // and with the same body. The cookies above are set first, for every address alike.
          const work = (async () => {
            // One lookup for both rules below, whatever the answer.
            const exists = await accountExists(email);
            // Only while sign-up is closed (invite-only: the Ops setting `signup.inviteOnly`):
            // an unknown address gets no link (and no account); the caller still sees the neutral
            // "sent" answer, so nothing says whether the address has an account.
            if (!(await signupAllowed()) && !exists) return;
            // ACA-2430: a request with no Origin is the native app (no Turnstile token): while
            // enforcement is on, a link to an address with no VERIFIED account counts against the
            // platform-wide hourly ceiling, and once it is spent no link is sent (the answer is the
            // same "sent", so nothing says whether the address is known). A verified account is
            // never counted or shut out. The per-address and per-network limits ran before this.
            if (ctx?.request && !ctx.headers?.get("origin")) {
              const policy = await turnstilePolicy({ whenUnknown: "default" });
              if (policy.enforce && !(await verifiedAccountExists(email)))
                if (!(await takeNativeMagicLinkSlot(policy))) return;
            }
            // The typed code (identity/sign-in-code.ts, ACA-2246) rides in the SAME email, for an
            // existing account only and only for a browser request (it works only in the browser
            // that asked): the code signs in, it never creates an account. Any earlier code of the
            // address is replaced. If the code can't be stored the link still goes out alone.
            let code: string | undefined;
            if (exists && ctx && browser) {
              try {
                const issued = await issueSignInCode(ctx.context.internalAdapter, email);
                await bindCodeToBrowser(ctx.context.internalAdapter, email, browser);
                code = issued;
              } catch (e) {
                warn("sign-in code not issued", {
                  emailDomain: email.split("@")[1] ?? "",
                  error: e instanceof Error ? e.name : "unknown",
                });
              }
            }
            // Bound before it is mailed; if the binding can't be stored, no link goes out (fail closed).
            if (ctx && linkBrowser)
              await bindLinkToBrowser(ctx.context.internalAdapter, token, linkBrowser);
            await sendAuthEmail({
              to: email,
              kind: "magic_link",
              url: magicLinkURL(
                { url, token },
                envConfig().siteUrl,
                await readAppLinksInFragment(),
              ),
              ...(code ? { code } : {}),
            });
          })().catch((e: unknown) => {
            // A value-free code only: a mail provider's error text can carry the address.
            warn("magic link: not sent", {
              emailDomain: email.split("@")[1] ?? "",
              code: failureCode(e),
            });
          });
          // The same answer after the same time for every address: an email for an account is not
          // waited for past the floor, and an address with no account (which sends nothing) waits
          // for it (equal-timing.ts).
          await raceToFloor(work, started);
        },
      }),
      // Sign-in by the code that same email carries (the plugin and its rules: sign-in-code.ts).
      // Its tries are counted per browser-bound code after the F46 check, never per address (CN-7).
      signInCodePlugin({ counter: signupAttempts, enabled: limits }),
      // Phone sign-in / verification for families on mobile (backlog 13.3). Twilio Verify issues,
      // rate-limits and checks the code (WhatsApp copy-code, SMS fallback), so Better Auth's own
      // code is unused. Off without the Verify secrets. No sign-up on verify: an account exists
      // first, and a signed-in user attaches a number with `updatePhoneNumber`. Staff keep
      // password/passkey + TOTP: a phone sign-in records no second factor (second-factor.ts).
      // A preview's fake Verify (phone-verify.ts, row 14.25) mounts it without the secrets.
      // A test passes `phoneCodes` (createAuthForTest) to mount it with a recording Verify instead.
      ...(twilioVerify() || fakeProviders() || opts.phoneCodes
        ? [
            phoneNumber({
              phoneNumberValidator: isE164,
              // Unknown number and no session: nothing to sign in or attach to, so don't pay for
              // a code (verify would 500) and still answer "sent", leaking nothing about accounts.
              // ACA-2221: a session may ask for a code to any number (attaching or changing its own), so a signed-in
              // caller is capped per user (5 codes an hour, 10 numbers a day; auth-rate-limit.ts `capPhoneSend`),
              // counted here before the paid send, on top of the per-number and per-network caps everyone keeps.
              // ACA-2225: every send that gets this far also spends the platform-wide hourly budget
              // (`capPhoneSendGlobal`), signed in or not, so many accounts cannot add up to an unbounded bill.
              sendOTP: async ({ phoneNumber: to }, ctx) => {
                if (ctx) {
                  const session = await getSessionFromCtx(ctx);
                  if (session) {
                    await capPhoneSend(
                      opts.phoneSend?.counter ?? phoneSendUserAttempts,
                      {
                        enabled: limits,
                        fromHttp: Boolean(ctx.request),
                        userId: session.user.id,
                        number: to,
                      },
                      opts.phoneSend?.limits,
                    );
                  } else {
                    const known = await ctx.context.adapter.findOne({
                      model: "user",
                      where: [{ field: "phoneNumber", value: to }],
                    });
                    if (!known) return;
                  }
                  await capPhoneSendGlobal(
                    phoneSendUserAttempts,
                    {
                      enabled: limits,
                      fromHttp: Boolean(ctx.request),
                      ...(session ? { userId: session.user.id } : {}),
                    },
                    opts.phoneSend?.global,
                  );
                }
                await (opts.phoneCodes ?? TWILIO_PHONE_CODES).start(to);
              },
              verifyOTP: async ({ phoneNumber: to, code }) =>
                (opts.phoneCodes ?? TWILIO_PHONE_CODES).check(to, code),
            }),
            // ACA-721: send-otp answers `codeLength`, the Verify service's own length (else six).
            phoneCodeLengthPlugin(),
          ]
        : []),
      // UAE PASS sign-in (backlog 16.3): on only where both UaePass secrets are set. Row 16.4:
      // the request plugin keeps a sign-in / link's authorize params to `ui_locales` (en / ar)
      // and `acr_values`; the provider refuses SOP1 profiles (`?error=uaepass_sop1`).
      ...(() => {
        const uaePass = uaePassOAuth(
          uaePassCredentials(),
          undefined,
          recordUaePassProfile,
          `${baseURL}${plan.basePath}/error`,
        );
        return uaePass ? [uaePassRequestPlugin(), genericOAuth({ config: [uaePass] })] : [];
      })(),
      // Better Auth dashboard (users, sessions, activity at dash.better-auth.com) — only where
      // the BetterAuthApiKey secret is set; it shares auth data with Better Auth Infrastructure.
      ...(dashKey ? [loadInfra().dash({ apiKey: dashKey })] : []),
    ],
  });
}

export type Auth = ReturnType<typeof create>;

let instance: Auth | null = null;

/** The Better Auth instance (created on first use, so module load never reads a secret). */
export function getAuth(): Auth {
  instance ??= create();
  return instance;
}

/**
 * Tests only: a second instance with the deployed limits on (`getAuth()` has them off under test), and with
 * `phoneCodes` the phone plugin mounted on a recording Verify (no Twilio secret is set under test); `phoneSend`
 * swaps the per-user send-otp cap's counter or limits.
 */
export function createAuthForTest(opts: {
  limits: boolean;
  phoneCodes?: PhoneCodes;
  phoneSend?: PhoneSendCapOverride;
}): Auth {
  return create(opts);
}

/** A session row's date as an ISO time (a JWT claim), or null when absent or not a date. */
export function isoTimeOf(v: unknown): string | null {
  if (!(v instanceof Date) && typeof v !== "string") return null;
  const at = new Date(v).getTime();
  return Number.isFinite(at) ? new Date(at).toISOString() : null;
}
