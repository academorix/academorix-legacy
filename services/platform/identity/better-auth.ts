import { dash } from "@better-auth/infra";
import { passkey } from "@better-auth/passkey";
import { ACADEMORIX_AUTH_SERVER } from "@academorix/identity/server";
import { toPublicId, uuidv7 } from "@academorix/db";
import { betterAuth } from "better-auth";
import { APIError as AuthAPIError, getSessionFromCtx } from "better-auth/api";
import { bearer, genericOAuth, jwt, magicLink, phoneNumber, twoFactor } from "better-auth/plugins";
import { normalizeEmail } from "@academorix/identity";
import { info, warn } from "encore.dev/log";
import pg from "pg";

import { ALL_SITE_APEXES, envConfig } from "../../lib/env-config";
import { isSiteHost } from "../../lib/site-hosts";
import { fakeProviders } from "../../lib/provider-mode";
import { authRateLimitStorage, CLIENT_IP_HEADER, emailRateLimitPlugin } from "./auth-rate-limit";
import { codeTriesDaily, signupAttempts } from "./cache";
import { SIGNUP_CLOSED_MESSAGE, accountExists, signupAllowed } from "./signup-gate";
import { db } from "./db";
import { activatePendingMemberships } from "./membership-store";
import { pendingLocaleOf, RESET_PASSWORD_TTL_SECONDS, sendAuthEmail } from "./mailer";
import { mintAppleClientSecret } from "./apple-client-secret";
import {
  appleSignInKey,
  authSecret,
  dashApiKey,
  isLocal,
  socialSecrets,
  twilioVerify,
  uaePassCredentials,
} from "./secrets";
import { uaePassOAuth, uaePassRequestPlugin } from "./uae-pass";
import { recordUaePassProfile } from "./uae-pass-verification";
import { checkPhoneCode, isE164, startPhoneCode } from "./phone-verify";
import { isOperatorCached } from "./impersonation";
import { passwordPolicyPlugin } from "./password-policy";
import { asSecondFactor, secondFactorForPath } from "./second-factor";
import { assertNoTrustedOriginsEnv } from "./trusted-origins-env";
import { signInMethodForPath } from "./sign-in-method";
import { markAppSession, noteSignIn, sessionClientOf } from "./sign-in-alert";
import {
  bindCodeToBrowser,
  markAskingBrowser,
  retireSibling,
  signInCodePlugin,
} from "./sign-in-code";
import { codeIdentifier, DISABLED_CODE_PATHS } from "./sign-in-code-rule";
import { signInLockoutPlugin } from "./sign-in-lockout";
import { siteOriginGuardPlugin } from "./site-origin-guard";
import { consoleHandoffPlugin } from "./console-handoff-redeem";
import { operatorSignInPlugin } from "./operator-sign-in";
import { ssoRedeemPlugin } from "./sso-redeem";
import { securityHooksPlugin } from "./security-hooks";
import { recordSecurityEvent } from "./security-events-store";
import { refuseDeletedAccount } from "./account-deleted-check";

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

const LOCAL_ORIGINS = [
  "http://localhost:5173",
  "http://localhost:5174",
  "http://localhost:3200", // console dev server (VITE_API_MODE=http)
  "http://localhost:4200", // e2e: console `vite preview` (tests/e2e)
  "http://localhost:4201", // e2e: console `vite dev` (E2E_CONSOLE_DEV=1)
  "http://localhost:3000",
  "http://localhost:3300", // ops console dev server (apps/operator, ADR-0015)
  "http://localhost:8081",
];

/** Origins allowed to use the cookie session and to be a callbackURL (console, workspace hosts). */
export function authTrustedOrigins(): string[] {
  return trustedOriginsFor(envConfig().trustedOrigins, isLocal());
}

/**
 * The trusted origins of an environment (pure): the static list, that environment's own hosts
 * (env-config `trustedOrigins`: `*.academorix.online` on staging-aws, the exact workers.dev
 * consoles on dev and in a preview; never another environment's), the app scheme, and the local
 * dev servers on a local run only.
 */
export function trustedOriginsFor(own: readonly string[], local: boolean): string[] {
  return [
    ...ACADEMORIX_AUTH_SERVER.trustedOrigins,
    ...own,
    APP_SCHEME_ORIGIN,
    ...(local ? LOCAL_ORIGINS : []),
  ];
}

/**
 * The mobile app's URL scheme (apps/mobile app.json `scheme`). Trusted only as a magic-link
 * `callbackURL`: Better Auth checks the callback against these origins. The native app sends no
 * `Origin` header, so this never widens the cookie-session CSRF check for a browser.
 */
export const APP_SCHEME_ORIGIN = "academorix://";
/** The callbackURL the app asks for; its magic link is then the app link below, not the API's. */
export const APP_MAGIC_LINK_CALLBACK = "academorix://magic-link";

/**
 * The link a magic-link email carries. A request from the app (its callbackURL) gets the
 * universal / app link `https://<site>/auth/magic?token=…`: the phone opens the app, which
 * completes the sign-in with its bearer (`GET /auth/magic-link/verify`, no browser cookie).
 * Without the app installed the site's page explains it. Everyone else keeps Better Auth's link.
 */
export function magicLinkURL(input: { url: string; token: string }, siteUrl: string): string {
  let callback: string | null = null;
  try {
    callback = new URL(input.url).searchParams.get("callbackURL");
  } catch {
    return input.url;
  }
  if (callback !== APP_MAGIC_LINK_CALLBACK) return input.url;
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
  return origins.some((o) => {
    const star = o.indexOf("://*.");
    if (star < 0) return u.origin === o;
    const scheme = o.slice(0, star);
    const suffix = o.slice(star + 4); // ".academorix.app"
    return u.protocol === `${scheme}:` && u.hostname.endsWith(suffix) && !u.port;
  });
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

/** The iOS / Android app id (apps/mobile app.json); native Apple ID tokens carry it as `aud`. */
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

function create() {
  const dashKey = dashApiKey();
  const plan = ACADEMORIX_AUTH_SERVER;
  const baseURL = envConfig().apiBaseUrl;
  return betterAuth({
    appName: "Academorix",
    baseURL,
    basePath: plan.basePath,
    secret: authSecret(),
    database: new pg.Pool({ connectionString: db.connectionString, max: 5 }),
    trustedOrigins: authTrustedOrigins(),
    // The email-code plugin's other routes (identity/sign-in-code.ts): only sign-in is wanted.
    disabledPaths: [...DISABLED_CODE_PATHS],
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
        const url = new URL(resetPageURLFor(onOps ? requestedOrigin : null));
        url.searchParams.set("token", token);
        await sendAuthEmail({ to: user.email, kind: "reset_password", url: url.toString() });
      },
      // Security alert: the reset link was used. The mailer swallows delivery failures, so the
      // reset itself never fails on email.
      onPasswordReset: async ({ user }) => {
        const at = new Date();
        await sendAuthEmail({
          to: user.email,
          kind: "password_changed",
          at,
          firstName: user.name.trim().split(/\s+/)[0] || null,
          dedupe: `${user.id}:${at.getTime()}`,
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
            // Invite-only (identity/signup-gate.ts): no new account from any route (email
            // sign-up, magic link, social, UAE PASS) while sign-up is closed.
            if (!signupAllowed())
              throw new AuthAPIError("FORBIDDEN", { message: SIGNUP_CLOSED_MESSAGE });
            return { data: { ...user, locale: pendingLocaleOf(user.email) } };
          },
        },
        // The address was proven (verification link, magic link): release the invites held back.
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
            const secondFactor = secondFactorForPath(ctx?.path);
            return {
              // secondFactorAt: a sign-in with a factor counts as a fresh one (lib/step-up.ts).
              // signInMethod: how it was made, for a realm's required methods (sign-in-method.ts).
              data: {
                ...session,
                secondFactor,
                secondFactorAt: secondFactor ? new Date() : null,
                signInMethod: signInMethodForPath(ctx?.path),
              },
            };
          },
          after: async (session, ctx) => {
            // The phone app's sessions are marked as such on the row (desktop-sign-in.ts reads it).
            await markAppSession({ id: session.id }, sessionClientOf(session.userAgent));
            await noteSignIn(session);
            // A sign-in by link or by emailed code used up one of the pair: retire the other.
            await retireSibling(session.userId, ctx?.path);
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
    account: { accountLinking: { allowDifferentEmails: true } },
    // Counted in the shared cache, per client address (auth-rate-limit.ts): Better Auth's
    // default memory store is per instance and would key every caller into one bucket.
    rateLimit: {
      enabled: !isLocal(),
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
      ...(envConfig().sessionCookieDomain
        ? {
            useSecureCookies: true,
            crossSubDomainCookies: { enabled: true, domain: envConfig().sessionCookieDomain },
          }
        : {}),
    },
    plugins: [
      // ADR-0021 §4: an academy website is never an Origin or a callback of sign-in.
      siteOriginGuardPlugin(),
      // Spec 044: the layered password rule on every route that sets a password.
      passwordPolicyPlugin(),
      // L.6: per-address limits on the email routes (`rateLimit` above is the per-network one).
      emailRateLimitPlugin(signupAttempts, !isLocal(), codeTriesDaily),
      // 7.13: per-account lockout after repeated wrong passwords (magic link / passkey still work).
      signInLockoutPlugin(signupAttempts, !isLocal()),
      bearer(),
      // Row 4.39: the mobile app's one-time "Open in console" token → a console cookie session.
      consoleHandoffPlugin(),
      // Passwordless Ops: email link + code, the enrolment guard and the enrolment upgrade (the
      // base's design, which the console revamp now follows: lead verdicts Z7, W8, X10).
      operatorSignInPlugin({
        opsOrigin,
        counter: signupAttempts,
        limits: !isLocal(),
        clientIp: (headers) => headers?.get(CLIENT_IP_HEADER)?.trim() || "unknown",
      }),
      ssoRedeemPlugin(),
      securityHooksPlugin(),
      jwt({
        jwt: {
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
          }),
        },
      }),
      // rpID is the console's registrable domain, not the API host (baseURL) — see envConfig.
      passkey({ rpName: "Academorix", rpID: envConfig().passkeyRpId }),
      // allowPasswordless: an account with no password (an operator signs in to Ops with a
      // passkey or an emailed code) can still turn two-step verification on; an account that has
      // a password is still asked for it. Kept because operators have no password: dropping it
      // would close the authenticator to every operator. For an operator, operator-sign-in.ts
      // decides first: starting an enrolment (ENROL_START_PATHS) only when invited or after a
      // proved factor. Turning two-step on or off, reading its secret URI and making backup codes
      // (PASSWORDLESS_FACTOR_PATHS) are open to an account with no password only for a roster
      // member, while the platform setting `security.factor.passwordlessOperators` is on (N8).
      // Changing an EXISTING factor (off, the secret URI, backup codes, enable over a factor)
      // also needs a fresh passkey or authenticator-code proof on the session
      // (operator-sign-in.ts freshStrongProof, FACTOR_CHANGE_NEEDS_PROOF): a session backed only
      // by an emailed link or code never changes a second factor (lead, wave 9).
      twoFactor({ issuer: "Academorix", allowPasswordless: true }),
      magicLink({
        expiresIn: 15 * 60,
        sendMagicLink: async ({ email, url, token }, ctx): Promise<void> => {
          // Delivered by notifications (Resend); never logged — the link and the code are
          // credentials. A magic link for a new address also creates the account, already verified.
          info("magic link requested", { emailDomain: email.split("@")[1] ?? "" });
          // F46: this browser's cookie, set for every address before anything is decided.
          const browser = ctx ? markAskingBrowser(ctx) : null;
          // One lookup for both rules below, whatever the answer.
          const exists = await accountExists(email);
          // Invite-only: an unknown address gets no link (and no account); the caller still sees
          // the neutral "sent" answer, so nothing says whether the address has an account.
          if (!signupAllowed() && !exists) return;
          // The typed code (identity/sign-in-code.ts) rides in the SAME email, for an existing
          // account only: the code signs in, it never creates an account. Any earlier code of the
          // address is replaced. If the code can't be stored the link still goes out alone.
          let code: string | undefined;
          if (exists) {
            try {
              await ctx?.context.internalAdapter.deleteVerificationByIdentifier(
                codeIdentifier(email),
              );
              const issued = await getAuth().api.createVerificationOTP({
                body: { email: normalizeEmail(email), type: "sign-in" },
              });
              // Without a request context there is no browser to bind to, and the code would
              // work nowhere: then the link goes out alone.
              if (ctx && browser) {
                await bindCodeToBrowser(ctx.context.internalAdapter, email, browser);
                code = issued;
              }
            } catch (e) {
              warn("sign-in code not issued", {
                emailDomain: email.split("@")[1] ?? "",
                error: e instanceof Error ? e.name : "unknown",
              });
            }
          }
          await sendAuthEmail({
            to: email,
            kind: "magic_link",
            url: magicLinkURL({ url, token }, envConfig().siteUrl),
            ...(code ? { code } : {}),
          });
        },
      }),
      // Sign-in by the code that same email carries (the plugin and its rules: sign-in-code.ts).
      signInCodePlugin(),
      // Phone sign-in / verification for families on mobile (backlog 13.3). Twilio Verify issues,
      // rate-limits and checks the code (WhatsApp copy-code, SMS fallback), so Better Auth's own
      // code is unused. Off without the Verify secrets. No sign-up on verify: an account exists
      // first, and a signed-in user attaches a number with `updatePhoneNumber`. Staff keep
      // password/passkey + TOTP: a phone sign-in records no second factor (second-factor.ts).
      // A preview's fake Verify (phone-verify.ts, row 14.25) mounts it without the secrets.
      ...(twilioVerify() || fakeProviders()
        ? [
            phoneNumber({
              phoneNumberValidator: isE164,
              // Unknown number and no session: nothing to sign in or attach to, so don't pay for
              // a code (verify would 500) and still answer "sent", leaking nothing about accounts.
              sendOTP: async ({ phoneNumber: to }, ctx) => {
                if (ctx) {
                  const known = await ctx.context.adapter.findOne({
                    model: "user",
                    where: [{ field: "phoneNumber", value: to }],
                  });
                  if (!known && !(await getSessionFromCtx(ctx))) return;
                }
                await startPhoneCode(to);
              },
              verifyOTP: async ({ phoneNumber: to, code }) => checkPhoneCode(to, code),
            }),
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
      ...(dashKey ? [dash({ apiKey: dashKey })] : []),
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
