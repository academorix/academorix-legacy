import { passkeyClient } from "@better-auth/passkey/client";
import { createAuthClient } from "better-auth/client";
import {
  jwtClient,
  magicLinkClient,
  phoneNumberClient,
  twoFactorClient,
} from "better-auth/client/plugins";

import { stableCodeIn } from "@academorix/domain";

import type { IdentityClient, TokenStore } from "../client";
import { IdentityError, type IdentityErrorCode } from "../errors";
import { phoneCodeLengthOf } from "../phone-code";
import { normalizeEmail } from "../policy";
import type {
  AuthMethod,
  AuthorityInvitationAccepted,
  AuthorityInvitationLookup,
  IdentitySession,
  LinkedAccount,
  LookupResult,
  PasskeySummary,
  SessionSummary,
  SignInOutcome,
} from "../types";

/*
 * Better Auth adapter.
 *
 * Better Auth covers credentials, sessions, passkeys, 2FA, OAuth, magic link and JWT. Two calls
 * are OURS, not Better Auth's, and go to the identity service (`apiBaseURL`):
 *
 *   POST /identity/lookup         identifier-first lookup (rate-limited, no enumeration)
 *   POST /identity/switch-tenant  sets the session's active tenant after a membership check
 *
 * Web uses the HttpOnly session cookie (`credentials: "include"`); native uses a bearer token
 * (server `bearer()` plugin → `set-auth-token` response header) kept in secure storage.
 * The server is not built here — see `src/core/server/README.md`.
 */

export interface BetterAuthIdentityOptions {
  /** Better Auth's mount point, e.g. `https://api.academorix.com/auth`. */
  baseURL: string;
  /** The identity service base for `lookup` / `switch-tenant`. Defaults to `baseURL`'s origin. */
  apiBaseURL?: string;
  /** Custom fetch (tests, Expo's fetch). */
  fetch?: typeof fetch;
  /** Bearer mode: where the token lives. Omit for cookie sessions (web). */
  bearer?: TokenStore;
  /**
   * Native apps: the platform passkey API (creation options JSON → registration response JSON).
   * With it, `registerPasskey` runs through identity's `/identity/me/passkeys/native/*` (the
   * app's ceremony reports its own origin and has no cookie); without it, the browser's.
   */
  nativePasskey?: NativePasskeyCeremony;
  /**
   * Native apps: the platform passkey assertion (request options JSON → authentication response
   * JSON). With it, `signInPasskey` runs through identity's `/identity/passkeys/native/sign-in/*`.
   */
  nativePasskeyGet?: NativePasskeyCeremony;
  /**
   * Native apps (ACA-2770): where this device's trusted-device token is kept (secure storage). A
   * browser keeps its token in an HttpOnly cookie instead; omit it on the web.
   */
  trustedDevice?: TokenStore;
}

/** The platform ceremony: PublicKeyCredentialCreationOptionsJSON in, RegistrationResponseJSON out. */
export type NativePasskeyCeremony = (
  options: Record<string, unknown>,
) => Promise<Record<string, unknown>>;

/** The slice of the Better Auth client this adapter uses — keeps us honest about the surface. */
type Result<T> = Promise<{
  data: T | null;
  error: { status?: number; code?: string; message?: string } | null;
}>;
type Loose = Record<string, unknown>;

export interface BetterAuthClientLike {
  signIn: {
    email(input: { email: string; password: string }): Result<Loose>;
    passkey(input?: Loose): Result<Loose>;
    social(input: {
      provider: string;
      callbackURL: string;
      errorCallbackURL?: string;
      disableRedirect?: boolean;
      idToken?: { token: string; nonce?: string; accessToken?: string };
      additionalParams?: Record<string, string>;
    }): Result<Loose>;
    magicLink(input: {
      email: string;
      callbackURL: string;
      /** Cloudflare Turnstile token (web only; the native apps send none). */
      turnstileToken?: string;
    }): Result<Loose>;
  };
  magicLink: { verify(input: { query: { token: string } }): Result<Loose> };
  phoneNumber: {
    sendOtp(input: { phoneNumber: string }): Result<Loose>;
    verify(input: {
      phoneNumber: string;
      code: string;
      updatePhoneNumber?: boolean;
    }): Result<Loose>;
  };
  twoFactor: {
    verifyTotp(input: { code: string; trustDevice?: boolean }): Result<Loose>;
    verifyOtp(input: { code: string; trustDevice?: boolean }): Result<Loose>;
    verifyBackupCode(input: { code: string; trustDevice?: boolean }): Result<Loose>;
    enable(input: { password?: string }): Result<{ totpURI: string; backupCodes: string[] }>;
    disable(input: { password?: string }): Result<Loose>;
    generateBackupCodes(input: { password?: string }): Result<{ backupCodes: string[] }>;
  };
  passkey: {
    addPasskey(input?: { name?: string }): Result<Loose>;
    listUserPasskeys(): Result<Loose[]>;
    deletePasskey(input: { id: string }): Result<Loose>;
  };
  /** ACA-2770: identity's own Better Auth route (`/auth/trusted-device/sign-in`). */
  trustedDevice: {
    signIn(input: { deviceToken?: string }): Result<Loose>;
  };
  signOut(): Result<Loose>;
  listAccounts(): Result<Loose[]>;
  linkSocial(input: {
    provider: string;
    callbackURL: string;
    errorCallbackURL?: string;
    disableRedirect?: boolean;
    additionalParams?: Record<string, string>;
  }): Result<Loose>;
  unlinkAccount(input: { accountId: string }): Result<Loose>;
  getSession(): Result<{ session: Loose; user: Loose }>;
  listSessions(): Result<Loose[]>;
  revokeSession(input: { token: string }): Result<Loose>;
  revokeOtherSessions(): Result<Loose>;
}

function mapError(e: {
  status?: number;
  code?: string;
  message?: string;
  details?: unknown;
  organization?: unknown;
  sso?: unknown;
}): IdentityError {
  const code = (e.code ?? "").toUpperCase();
  // Identity's organization rule (org-sso-sign-in.ts): the organization signs in only through its
  // single sign-on; the answer names it and its connection so the page can say which way to use.
  if (code === "ORGANIZATION_SSO_REQUIRED")
    return new IdentityError("sso_required", e.message, e.code, {
      name: typeof e.organization === "string" ? e.organization : "",
      sso: typeof e.sso === "string" && e.sso.trim() ? e.sso : null,
    });
  // Option A (FIG-88): a guest may not hold an owner or admin role in such an organization.
  if (code === "ORGANIZATION_GUEST_ROLE_REFUSED")
    return new IdentityError("guest_role_refused", e.message, e.code, {
      name: typeof e.organization === "string" ? e.organization : "",
      sso: null,
    });
  let c: IdentityErrorCode = "unknown";
  if (e.status === 429) c = "rate_limited";
  // Identity's desktop-window guard (desktop-window-guard.ts, ACA-2854): a desktop app's own
  // window posted a sign-in; the real cause is "use the browser", never a wrong password.
  else if (code === "SIGN_IN_WITH_BROWSER") c = "use_browser";
  // Our own services' stable code (`details.fields`), whatever the coarse status.
  else if (stableCodeIn(e.details) === "step_up_required") c = "second_factor_required";
  // Identity's factor-bound guard (operator-sign-in.ts, ACA-2432): this session must prove a
  // factor (sign in again with the authenticator or a passkey) before changing one.
  else if (code === "SECOND_FACTOR_REQUIRED") c = "second_factor_required";
  // Better Auth's freshness rule (and ours for a passwordless two-step): sign in again first.
  else if (code === "SESSION_NOT_FRESH") c = "unauthenticated";
  else if (
    code.includes("INVALID_EMAIL_OR_PASSWORD") ||
    code.includes("INVALID_PASSWORD") ||
    code.includes("USER_NOT_FOUND") ||
    // A social sign-in for an account that doesn't exist (implicit sign-up is off).
    code.includes("SIGNUP_DISABLED") ||
    code.includes("SIGN_UP_DISABLED")
  )
    c = "invalid_credentials";
  else if (
    code.includes("INVALID_CODE") ||
    code.includes("INVALID_TWO_FACTOR") ||
    code.includes("OTP")
  )
    c = "invalid_code";
  else if (code.includes("EXPIRED") || code.includes("INVALID_TOKEN")) c = "link_expired";
  else if (code.includes("CANCEL") || code.includes("NOT_ALLOWED")) c = "cancelled";
  else if (code === "FAILED_PRECONDITION") c = "method_unavailable";
  else if (e.status === 401) c = "unauthenticated";
  else if (e.status === 404) c = "not_a_member";
  return new IdentityError(c, e.message, e.code);
}

async function unwrap<T>(r: Result<T>): Promise<T> {
  let res: Awaited<Result<T>>;
  try {
    res = await r;
  } catch (e) {
    throw new IdentityError("network", e instanceof Error ? e.message : "Network error");
  }
  if (res.error) throw mapError(res.error);
  return res.data as T;
}

const str = (v: unknown): string | null =>
  typeof v === "string" ? v : v instanceof Date ? v.toISOString() : null;

/** Wraps a Better Auth client (real or fake) as an `IdentityClient`. */
export function fromBetterAuthClient(
  ba: BetterAuthClientLike,
  opts: Omit<BetterAuthIdentityOptions, "baseURL"> & {
    apiBaseURL: string;
    /** The sign-in passkey challenge this client last fetched (ACA-2765: a signed-out report). */
    passkeyChallenge?: PasskeyChallengeSeen;
  },
): IdentityClient {
  const seen: PasskeyChallengeSeen = opts.passkeyChallenge ?? { challenge: null };
  const doFetch = opts.fetch ?? fetch;
  const method: AuthMethod = opts.bearer ? "bearer" : "session_cookie";

  async function api<T>(
    path: string,
    body: unknown,
    headers: Record<string, string> = {},
  ): Promise<T> {
    const token = opts.bearer ? await opts.bearer.get() : null;
    let res: Response;
    try {
      res = await doFetch(`${opts.apiBaseURL.replace(/\/$/, "")}${path}`, {
        method: "POST",
        credentials: opts.bearer ? "omit" : "include",
        headers: {
          "content-type": "application/json",
          ...(token ? { authorization: `Bearer ${token}` } : {}),
          ...headers,
        },
        body: JSON.stringify(body),
      });
    } catch (e) {
      throw new IdentityError("network", e instanceof Error ? e.message : "Network error");
    }
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as {
        code?: string;
        message?: string;
        details?: unknown;
      };
      throw mapError({ status: res.status, ...err });
    }
    return (await res.json()) as T;
  }

  async function currentSession(): Promise<IdentitySession | null> {
    const data = await unwrap(ba.getSession()).catch((e: unknown) => {
      if (e instanceof IdentityError && e.code === "unauthenticated") return null;
      throw e;
    });
    if (!data?.session || !data.user) return null;
    const s = data.session;
    const u = data.user;
    return {
      sessionId: str(s["id"]) ?? "",
      userId: str(u["id"]) ?? "",
      personId: str(u["personId"]),
      method,
      activeTenantId: str(s["activeTenantId"]),
      expiresAt: str(s["expiresAt"]),
      token: opts.bearer ? await opts.bearer.get() : null,
      twoFactorEnabled: u["twoFactorEnabled"] === true,
      signInMethod: str(s["signInMethod"]),
      signedInAt: str(s["createdAt"]),
    };
  }

  /**
   * ACA-2770: Better Auth asked for the second step. A device the account trusted skips it here
   * (identity's `/auth/trusted-device/sign-in`: the browser's HttpOnly cookie, or the app's stored
   * token); otherwise the challenge stands, with how many days the box may offer. Any failure of this
   * step (an old server, the switch off, the network) is "ask", with no box: never a lost sign-in.
   */
  async function trustedStep(): Promise<SignInOutcome> {
    const ask = (days: number): SignInOutcome => ({
      status: "two_factor_required",
      factors: ["totp", "otp", "backup_code"],
      rememberDays: days,
    });
    const deviceToken = opts.trustedDevice ? await opts.trustedDevice.get() : null;
    let answer: Loose | null;
    try {
      answer = await unwrap(ba.trustedDevice.signIn(deviceToken ? { deviceToken } : {}));
    } catch {
      return ask(0);
    }
    if (!answer || answer["signedIn"] !== true) {
      const days = answer?.["offerDays"];
      return ask(typeof days === "number" && Number.isInteger(days) && days > 0 ? days : 0);
    }
    const next = answer["deviceToken"];
    if (opts.trustedDevice && typeof next === "string") await opts.trustedDevice.set(next);
    return outcome({ token: answer["token"] });
  }

  /** ACA-2770: trust this device after a sign-in with the authenticator app (never fails it). */
  async function rememberDevice(): Promise<void> {
    try {
      const r = await api<unknown>(
        "/identity/me/trusted-devices",
        {},
        { "idempotency-key": idempotencyKey() },
      );
      const token = r !== null && typeof r === "object" ? Reflect.get(r, "deviceToken") : null;
      if (opts.trustedDevice && typeof token === "string") await opts.trustedDevice.set(token);
    } catch {
      /* not offered (the policy, an operator) or not reachable: the next sign-in asks again */
    }
  }

  /** Every successful sign-in step funnels here. */
  async function outcome(data: Loose | null): Promise<SignInOutcome> {
    if (data && data["twoFactorRedirect"] === true) return trustedStep();
    // Social sign-in runs with disableRedirect, so Better Auth answers `redirect: false` plus the url.
    if (data && typeof data["url"] === "string" && typeof data["token"] !== "string") {
      return { status: "redirect", url: data["url"] };
    }
    // Bearer: the token also comes back in the body for email / magic-link sign-in.
    if (opts.bearer && data && typeof data["token"] === "string")
      await opts.bearer.set(data["token"]);
    const session = await currentSession();
    if (!session) throw new IdentityError("unauthenticated", "Sign-in didn't create a session.");
    return { status: "signed_in", session };
  }

  const client: IdentityClient = {
    async lookup(email) {
      const r = await api<LookupResult>("/identity/lookup", { email: normalizeEmail(email) });
      return { ...r, email: normalizeEmail(email) };
    },

    signInPassword: async ({ email, password, turnstileToken }) =>
      outcome(
        await unwrap(
          ba.signIn.email({
            email: normalizeEmail(email),
            password,
            ...(turnstileToken ? { turnstileToken } : {}),
          }),
        ),
      ),

    async signInPasskey(input) {
      if (!opts.nativePasskeyGet)
        return outcome(
          await unwrap(ba.signIn.passkey(input?.autoFill ? { autoFill: true } : undefined)),
        );
      // Discoverable credentials: no email is sent, so nothing says whether an account exists.
      const start = await api<{ options: Record<string, unknown>; challenge: string }>(
        "/identity/passkeys/native/sign-in/options",
        {},
      );
      const issued = start.options["challenge"];
      seen.challenge = typeof issued === "string" ? issued : null;
      const response = await opts.nativePasskeyGet(start.options);
      const r = await api<{ token: string }>("/identity/passkeys/native/sign-in/verify", {
        challenge: start.challenge,
        response,
      });
      return outcome({ token: r.token });
    },

    signInSocial: async ({
      provider,
      callbackURL,
      errorCallbackURL,
      idToken,
      authorizationParams,
    }) =>
      outcome(
        await unwrap(
          ba.signIn.social({
            provider,
            callbackURL,
            errorCallbackURL,
            disableRedirect: true,
            ...(authorizationParams ? { additionalParams: { ...authorizationParams } } : {}),
            // Native sign-in (Apple / Google SDKs): the server verifies the ID token directly.
            ...(idToken
              ? { idToken: typeof idToken === "string" ? { token: idToken } : idToken }
              : {}),
          }),
        ),
      ),

    async requestMagicLink({ email, callbackURL, turnstileToken }) {
      await unwrap(
        ba.signIn.magicLink({
          email: normalizeEmail(email),
          callbackURL,
          ...(turnstileToken ? { turnstileToken } : {}),
        }),
      );
    },

    verifyMagicLink: async ({ token }) =>
      outcome(await unwrap(ba.magicLink.verify({ query: { token } }))),

    // ACA-721: send-otp answers `codeLength` (the Verify service's length); six when it doesn't.
    requestPhoneCode: async ({ phoneNumber }) => ({
      codeLength: phoneCodeLengthOf(
        await unwrap(ba.phoneNumber.sendOtp({ phoneNumber: phoneNumber.trim() })),
      ),
    }),

    verifyPhoneCode: async ({ phoneNumber, code }) =>
      outcome(
        await unwrap(ba.phoneNumber.verify({ phoneNumber: phoneNumber.trim(), code: code.trim() })),
      ),

    async attachPhone({ phoneNumber, code }) {
      await unwrap(
        ba.phoneNumber.verify({
          phoneNumber: phoneNumber.trim(),
          code: code.trim(),
          updatePhoneNumber: true,
        }),
      );
    },

    async verify2FA({ factor, code, trustDevice }) {
      // ACA-2770: Better Auth's own trust cookie is never asked for (the server clears it anyway);
      // identity trusts the device after the sign-in, under the realm policy.
      const input = { code: code.trim() };
      const r =
        factor === "totp"
          ? ba.twoFactor.verifyTotp(input)
          : factor === "otp"
            ? ba.twoFactor.verifyOtp(input)
            : ba.twoFactor.verifyBackupCode(input);
      const out = await outcome(await unwrap(r));
      // Only the authenticator app's code may trust a device (a backup code is the way in when the
      // usual factor is lost; the server refuses it too).
      if (out.status === "signed_in" && trustDevice === true && factor === "totp")
        await rememberDevice();
      return out;
    },

    trustedDeviceToken: async () => (opts.trustedDevice ? opts.trustedDevice.get() : null),

    async forgetTrustedDeviceToken() {
      await opts.trustedDevice?.clear();
    },

    async signOut() {
      try {
        await unwrap(ba.signOut());
      } finally {
        await opts.bearer?.clear();
      }
    },

    session: currentSession,

    async switchTenant(tenantId) {
      await api("/identity/switch-tenant", { tenantId }, { "idempotency-key": idempotencyKey() });
      const s = await currentSession();
      if (!s) throw new IdentityError("unauthenticated");
      return s;
    },

    consoleHandoff: () =>
      api<{ token: string; expiresAt: string }>("/identity/console-handoff", {}),

    async redeemConsoleHandoff(token) {
      // A Better Auth plugin route (identity console-handoff.ts): its answer sets the cookie.
      await api("/auth/console-handoff/redeem", { token });
    },

    // Better Auth plugin routes (identity operator-sign-in.ts): the last two set the cookie.
    async requestOperatorSignIn(input) {
      const r = await api<{ expiresInSeconds?: unknown; resendInSeconds?: unknown }>(
        "/auth/operator-sign-in/request",
        input,
      );
      return {
        expiresInSeconds: typeof r.expiresInSeconds === "number" ? r.expiresInSeconds : 600,
        resendInSeconds: typeof r.resendInSeconds === "number" ? r.resendInSeconds : 45,
      };
    },
    async operatorSignInWithLink(input) {
      await api("/auth/operator-sign-in/link", input);
    },
    async operatorSignInWithCode(input) {
      await api("/auth/operator-sign-in/code", input);
    },
    // The academy console's typed code (identity sign-in-code.ts, Better Auth's emailOTP route).
    async signInWithEmailCode(input) {
      await api("/auth/sign-in/email-otp", { email: input.email, otp: input.code });
    },

    // No Idempotency-Key: each call mints a fresh code (identity custom-host-sign-in.ts).
    authorizeCustomHost: (input) =>
      api<{ code: string; expiresAt: string }>("/identity/custom-host/authorize", input),

    // Oversight invitations (identity authority-members.action.ts, ACA-2998 F22): the token is the
    // secret and rides the BODY; the lookup is public, the accept needs this session's cookie.
    authorityInvitation: (token) =>
      api<AuthorityInvitationLookup>("/public/authority/invitations/lookup", { token }),
    acceptAuthorityInvitation: (token) =>
      api<AuthorityInvitationAccepted>("/authority/invitations/accept", { token }),

    // Single sign-on (identity sso.ts): a redirect address, built here and never fetched.
    ssoStartUrl({ connection, host }) {
      const q = new URLSearchParams({ connection, return: host });
      return `${opts.apiBaseURL.replace(/\/$/, "")}/public/sso/start?${q.toString()}`;
    },

    // A Better Auth plugin route (identity sso-redeem.ts): its answer sets the session cookie.
    async redeemSso(code) {
      const r = await api<{ returnHost?: unknown }>("/auth/sso/redeem", { code });
      return { returnHost: typeof r.returnHost === "string" && r.returnHost ? r.returnHost : null };
    },

    // No Idempotency-Key: each call mints a fresh code (identity desktop-sign-in.ts).
    authorizeDesktop: (input) =>
      api<{ code: string; expiresAt: string; redirectUri?: string }>(
        "/identity/desktop/authorize",
        input,
      ),

    async exchangeDesktopCode(input) {
      // The token is this app's credential: it has nowhere to live in a cookie client.
      if (!opts.bearer) throw new IdentityError("method_unavailable");
      const r = await api<{ token?: unknown }>("/identity/desktop/exchange", input);
      if (typeof r.token !== "string" || !r.token)
        throw new IdentityError("unknown", "Sign-in didn't create a session.");
      return outcome({ token: r.token });
    },

    async signOutDesktop() {
      try {
        await api("/identity/desktop/sign-out", {});
      } catch (e) {
        // The server answered that there is nothing of ours to end (the session is already
        // gone, or it is not the app's): forget the token. Anything else (offline, a server
        // error, a rate limit) keeps the token, so the caller can try again: a token that is
        // forgotten while its session lives can never be ended from this device.
        if (
          e instanceof IdentityError &&
          (e.code === "unauthenticated" || e.code === "method_unavailable")
        ) {
          await opts.bearer?.clear();
          return;
        }
        throw e;
      }
      await opts.bearer?.clear();
    },

    async listLinkedAccounts() {
      return ((await unwrap(ba.listAccounts())) ?? []).map((r): LinkedAccount => ({
        id: str(r["id"]) ?? "",
        provider: str(r["providerId"]) ?? "",
        createdAt: str(r["createdAt"]) ?? "",
      }));
    },

    async linkSocial({ provider, callbackURL, errorCallbackURL, authorizationParams }) {
      const r = await unwrap(
        ba.linkSocial({
          provider,
          callbackURL,
          errorCallbackURL,
          disableRedirect: true,
          ...(authorizationParams ? { additionalParams: { ...authorizationParams } } : {}),
        }),
      );
      const url = r?.["url"];
      if (typeof url !== "string") throw new IdentityError("unknown", "No link URL returned.");
      return { url };
    },

    async unlinkAccount(id) {
      await unwrap(ba.unlinkAccount({ accountId: id }));
    },

    async listSessions() {
      const [rows, cur] = await Promise.all([unwrap(ba.listSessions()), currentSession()]);
      return (rows ?? []).map((r): SessionSummary => ({
        sessionId: str(r["token"]) ?? str(r["id"]) ?? "",
        current: str(r["id"]) === cur?.sessionId,
        createdAt: str(r["createdAt"]) ?? "",
        lastActiveAt: str(r["updatedAt"]),
        device: str(r["userAgent"]),
      }));
    },

    async revokeSession(sessionId) {
      await unwrap(ba.revokeSession({ token: sessionId }));
    },

    async revokeOtherSessions() {
      await unwrap(ba.revokeOtherSessions());
    },

    async registerPasskey(input) {
      if (opts.nativePasskey) {
        const start = await api<{ options: Record<string, unknown>; challenge: string }>(
          "/identity/me/passkeys/native/options",
          {},
        );
        const response = await opts.nativePasskey(start.options);
        const pk = await api<Loose>(
          "/identity/me/passkeys/native/verify",
          { challenge: start.challenge, response, ...(input?.name ? { name: input.name } : {}) },
          { "idempotency-key": idempotencyKey() },
        );
        return { ...toPasskey(pk), backupCodes: codesOf(pk) };
      }
      const pk = await unwrap(
        ba.passkey.addPasskey(input?.name ? { name: input.name } : undefined),
      );
      return { ...toPasskey(pk ?? {}), backupCodes: codesOf(pk ?? {}) };
    },

    async listPasskeys() {
      return ((await unwrap(ba.passkey.listUserPasskeys())) ?? []).map(toPasskey);
    },

    async removePasskey(id) {
      await unwrap(ba.passkey.deletePasskey({ id }));
    },

    async reportPasskeyFailure(report) {
      // Spent with this report: a challenge admits one signed-out report and is never resent.
      const challenge = seen.challenge;
      seen.challenge = null;
      try {
        const r = await api<{ recorded?: unknown }>("/identity/passkey/client-failed", {
          ceremony: report.ceremony,
          name: report.name,
          app: report.app,
          ...(challenge && report.ceremony === "sign_in" ? { challenge } : {}),
        });
        return r.recorded === true;
      } catch {
        return false;
      }
    },

    async enrollTwoFactor({ password }) {
      const r = await unwrap(ba.twoFactor.enable(password ? { password } : {}));
      return { totpURI: r.totpURI, backupCodes: r.backupCodes };
    },

    async confirmTwoFactor({ code }) {
      // Better Auth turns two-factor on with the first valid code after `enable`.
      await unwrap(ba.twoFactor.verifyTotp({ code: code.trim() }));
    },

    async regenerateBackupCodes({ password }) {
      const r = await unwrap(ba.twoFactor.generateBackupCodes(password ? { password } : {}));
      return r?.backupCodes ?? [];
    },

    async disableTwoFactor({ password }) {
      await unwrap(ba.twoFactor.disable(password ? { password } : {}));
    },

    async passwordPolicy(input) {
      const r = await api<{ minLength: number; maxLength: number }>(
        "/identity/password/policy",
        input?.token ? { token: input.token } : {},
      );
      return { minLength: r.minLength, maxLength: r.maxLength, breachCheck: true };
    },
  };
  return client;
}

const idempotencyKey = () =>
  `idem_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

/**
 * The backup codes identity puts on an enrolment's answer (ACA-2707,
 * services/id/identity/src/modules/identity/actions/backup-codes-plugin.ts); none when it issued none.
 */
function codesOf(r: Loose): readonly string[] {
  const codes = r["backupCodes"];
  return Array.isArray(codes) ? codes.filter((c): c is string => typeof c === "string") : [];
}

function toPasskey(r: Loose): PasskeySummary {
  const dt = r["deviceType"];
  return {
    id: str(r["id"]) ?? "",
    name: str(r["name"]),
    createdAt: str(r["createdAt"]) ?? "",
    deviceType: dt === "singleDevice" || dt === "multiDevice" ? dt : null,
  };
}

/**
 * The Better Auth client with the plugins our server enables (see `src/core/server`), typed as the
 * surface this adapter uses. Better Auth's inferred client type is too large to write into a
 * declaration file (TS7056 in the tsdown dts build) and names zod internals.
 */
export function createBetterAuthClient(
  opts: BetterAuthIdentityOptions,
  seen?: PasskeyChallengeSeen,
): BetterAuthClientLike {
  const bearer = opts.bearer;
  /** ACA-2765: keep the challenge of the browser's sign-in passkey options (never sent on its own). */
  const notePasskeyOptions = (ctx: { data?: unknown; request?: unknown; response: Response }) => {
    if (!seen) return;
    const url = passkeyOptionsURL(ctx.request) || ctx.response.url;
    if (!url.endsWith("/passkey/generate-authenticate-options")) return;
    const data = ctx.data;
    const challenge =
      data !== null && typeof data === "object" ? Reflect.get(data, "challenge") : undefined;
    seen.challenge = typeof challenge === "string" ? challenge : null;
  };
  const client = createAuthClient({
    baseURL: opts.baseURL,
    plugins: [
      passkeyClient(),
      twoFactorClient(),
      magicLinkClient(),
      phoneNumberClient(),
      jwtClient(),
    ],
    fetchOptions: {
      ...(opts.fetch ? { customFetchImpl: opts.fetch } : {}),
      ...(bearer
        ? {
            credentials: "omit" as const,
            auth: { type: "Bearer" as const, token: async () => (await bearer.get()) ?? "" },
            onSuccess: async (ctx: { data?: unknown; request?: unknown; response: Response }) => {
              notePasskeyOptions(ctx);
              const t = ctx.response.headers.get("set-auth-token");
              if (t) await bearer.set(t);
            },
          }
        : {
            credentials: "include" as const,
            onSuccess: (ctx: { data?: unknown; request?: unknown; response: Response }) =>
              notePasskeyOptions(ctx),
          }),
    },
  });
  // ACA-2199: a one-time link is never consumed by a GET. Better Auth's own `magicLink.verify` is a GET, so the
  // app confirms through the server's POST (`/links/confirm`, services/id/identity/src/modules/identity/functions/one-time-links.function.ts);
  // the response, and the bearer token the success hook keeps, are the same as the GET's were. There is no GET
  // fallback (ACA-2234 removed it once production served the confirm route): every answer of the POST is final.
  type Raw = Record<string, unknown> & {
    magicLink: Record<string, unknown>;
    $fetch: (path: string, init: Record<string, unknown>) => Promise<unknown>;
  };
  return new Proxy(client as unknown as Raw, {
    get(target, prop) {
      // ACA-2770: identity's trusted-device step, on the same transport as Better Auth's own
      // two-factor routes (the challenge cookie, the bearer and its `set-auth-token`).
      if (prop === "trustedDevice")
        return {
          signIn: async (body: { deviceToken?: string }) =>
            target.$fetch("/trusted-device/sign-in", { method: "POST", body }),
        };
      if (prop === "magicLink")
        return {
          ...target.magicLink,
          verify: async ({ query }: { query: { token: string } }) =>
            target.$fetch("/links/confirm", {
              method: "POST",
              body: { kind: "magic-link", token: query.token },
            }),
        };
      return target[prop as string];
    },
  }) as unknown as BetterAuthClientLike;
}

/** `IdentityClient` over Better Auth. Pass `bearer` for native, omit it for web cookies. */
export function createBetterAuthIdentityClient(opts: BetterAuthIdentityOptions): IdentityClient {
  const passkeyChallenge: PasskeyChallengeSeen = { challenge: null };
  return fromBetterAuthClient(createBetterAuthClient(opts, passkeyChallenge), {
    ...opts,
    apiBaseURL: opts.apiBaseURL ?? new URL(opts.baseURL).origin,
    passkeyChallenge,
  });
}

/** The sign-in passkey challenge a client last fetched, shared by its two halves (ACA-2765). */
export interface PasskeyChallengeSeen {
  challenge: string | null;
}

/** The URL of a better-fetch request context, when it has one. */
function passkeyOptionsURL(request: unknown): string {
  if (request === null || typeof request !== "object") return "";
  const url: unknown = Reflect.get(request, "url");
  return typeof url === "string"
    ? (url.split("?")[0] ?? "")
    : url instanceof URL
      ? url.pathname
      : "";
}
