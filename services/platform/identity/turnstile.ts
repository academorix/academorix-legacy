import { ERROR_CODE_FIELD } from "@academorix/domain";
import { appMeta } from "encore.dev";
import { warn } from "encore.dev/log";
import { APIError } from "encore.dev/api";
import { APIError as AuthAPIError, createAuthMiddleware } from "better-auth/api";
import type { BetterAuthPlugin } from "better-auth";
import { config, settings } from "~encore/clients";

import { coded, withCode } from "../../lib/errors";
import { consume, hit, type RateLimitRule } from "../../lib/rate-limit";
import { signupAttempts } from "./cache";
import { CLIENT_IP_HEADER } from "./auth-rate-limit";
import {
  decidePasswordTurnstile,
  passwordEnforcementFrom,
  passwordFormAsked,
  passwordTurnstileActionFor,
  PASSWORD_TURNSTILE_FLAG,
  type PasswordTurnstileAction,
} from "./password-turnstile-rule";
import { turnstileSecret } from "./secrets";

/*
 * Cloudflare Turnstile in front of sign-up and the web sign-in link (ACA-2430, owner decision 2026-11-26).
 *
 * Where: `POST /signup/account` (always asked while enforcement is on: the native apps never call
 * it) and `POST /auth/sign-in/magic-link` (asked of web requests only, see below).
 *
 * Policy is settings (identity/settings.ts, platform scope, so each environment is switched on
 * on its own): `security.turnstile.enforce` (default OFF until the owner has placed the secret and
 * the console's site key), the ceiling on new unverified accounts per hour, and the ceiling on
 * native magic links per hour. Read through the Settings Service, kept 60 s in-process; a service
 * that can't answer reads as the last known policy, and with none read yet as enforcement ON (fail
 * closed: an outage of the Settings Service or the cache refuses web sign-up, and with no secret
 * set that means refused until it is back, rather than open to bots).
 *
 * Fail closed: with enforcement on, a missing token, a failed check, a wrong `action`, a hostname
 * that is not one of our own, an unreachable Cloudflare or a missing secret all refuse.
 *
 * The native apps (iOS 1.1.0, Android) sign in by magic link and cannot send a token. A request
 * is "web" when it carries an `Origin` header (a browser always sends one on a POST); one without
 * it is treated as native and not asked. ANYONE CAN OMIT `Origin`, so this is a bypass by design:
 * what bounds it is the existing per-address (5 / 15 min) and per-network limits (they run first)
 * plus a global ceiling on native magic links per hour that counts only addresses with no verified
 * account and, once spent, silently sends no link to such an address (the same answer, no oracle;
 * an app user with a verified account is never counted or shut out), and a global ceiling on
 * password sign-up attempts per hour, taken after the per-address and per-network limits. The
 * follow-up that closes it is App Attest (iOS) and Play Integrity (Android); not built here.
 *
 * ACA-2952 wave 2: password sign-in and password reset (request and confirm) ask for a token too,
 * behind their own switch, the global flag `identity.turnstile.passwordForms` (off everywhere).
 * The decisions are pure (password-turnstile-rule.ts); this file reads the flag and the secret, asks
 * Cloudflare and answers with the same three refusal codes.
 *
 * The secret key and the token are never logged or returned.
 */

export const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
export type TurnstileAction =
  | "signup"
  | "magic-link"
  | "password-sign-in"
  | "password-reset"
  | "password-reset-confirm";
/** The body field a client sends the widget's token in. */
export const TURNSTILE_BODY_FIELD = "turnstileToken";
const MAX_TOKEN_LENGTH = 2048;

export interface TurnstilePolicy {
  enforce: boolean;
  newAccountsPerHour: number;
  nativeMagicLinksPerHour: number;
}

export const TURNSTILE_DEFAULTS: TurnstilePolicy = {
  enforce: false,
  newAccountsPerHour: 300,
  nativeMagicLinksPerHour: 1000,
};

const KEYS = {
  enforce: "security.turnstile.enforce",
  newAccountsPerHour: "security.signup.newAccountsPerHour",
  nativeMagicLinksPerHour: "security.turnstile.nativeMagicLinksPerHour",
} as const;

const POLICY_TTL_MS = 60_000;
let cache: { at: number; policy: TurnstilePolicy } | null = null;

const boundedInt = (v: unknown, fallback: number, min: number, max: number): number =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : fallback;

/**
 * `whenUnknown`: what applies when Settings can't be read and nothing is cached yet. "enforce"
 * (the default) fails closed, for account creation. "default" uses the setting's own default
 * (off): the sign-in link and the availability answer, so a Settings outage never stops an
 * existing member or an invitee signing in while enforcement is off.
 */
export async function turnstilePolicy(
  opts: { whenUnknown?: "enforce" | "default" } = {},
): Promise<TurnstilePolicy> {
  if (testing.policy) return testing.policy;
  const now = Date.now();
  if (cache && now - cache.at < POLICY_TTL_MS) return cache.policy;
  try {
    const r = await settings.platformValues({ keys: Object.values(KEYS) });
    const policy: TurnstilePolicy = {
      enforce: r.values[KEYS.enforce] === true,
      newAccountsPerHour: boundedInt(
        r.values[KEYS.newAccountsPerHour],
        TURNSTILE_DEFAULTS.newAccountsPerHour,
        10,
        100_000,
      ),
      nativeMagicLinksPerHour: boundedInt(
        r.values[KEYS.nativeMagicLinksPerHour],
        TURNSTILE_DEFAULTS.nativeMagicLinksPerHour,
        10,
        1_000_000,
      ),
    };
    cache = { at: now, policy };
    return policy;
  } catch (e) {
    warn(
      "turnstile policy unavailable; the last known policy applies, else enforcement on (fail closed) for sign-up and the default for the sign-in link",
      {
        error: e instanceof Error ? e.message : String(e),
      },
    );
    // Nothing read yet and nobody to ask: account creation fails closed ("enforce", never "open");
    // the sign-in link takes the setting's default, so sign-in never depends on Settings being up.
    if (cache) return cache.policy;
    return opts.whenUnknown === "default"
      ? { ...TURNSTILE_DEFAULTS }
      : { ...TURNSTILE_DEFAULTS, enforce: true };
  }
}

/** What Cloudflare's siteverify answers (the fields we use). */
export interface TurnstileVerdict {
  success: boolean;
  hostname?: string;
  action?: string;
  "error-codes"?: string[];
}
export type TurnstileVerifier = (input: {
  secret: string;
  token: string;
  remoteIp: string | null;
}) => Promise<TurnstileVerdict>;

/** The real call: Cloudflare's siteverify, 5 s. Never reached under `encore test`. */
export const cloudflareVerifier: TurnstileVerifier = async ({ secret, token, remoteIp }) => {
  const body = new URLSearchParams({ secret, response: token });
  if (remoteIp) body.set("remoteip", remoteIp);
  const res = await fetch(TURNSTILE_VERIFY_URL, {
    method: "POST",
    body,
    signal: AbortSignal.timeout(5_000),
  });
  if (!res.ok) throw new Error(`siteverify answered ${res.status}`);
  return (await res.json()) as TurnstileVerdict;
};

// Test seam (`encore test` only): pin the policy, the secret and the verifier.
const testing: {
  policy: TurnstilePolicy | null;
  secret: string | null | undefined;
  verifier: TurnstileVerifier | null;
  passwordForms: boolean | null;
} = { policy: null, secret: undefined, verifier: null, passwordForms: null };

export function turnstileForTest(
  v: {
    policy?: TurnstilePolicy | null;
    secret?: string | null;
    verifier?: TurnstileVerifier | null;
    /** ACA-2952 wave 2: pin `identity.turnstile.passwordForms`. */
    passwordForms?: boolean | null;
  } | null,
): void {
  if (appMeta().environment.type !== "test")
    throw new Error("turnstile test seam is for tests only");
  testing.policy = v?.policy ?? null;
  testing.secret = v && "secret" in v ? v.secret : undefined;
  testing.verifier = v?.verifier ?? null;
  testing.passwordForms = v?.passwordForms ?? null;
  cache = null;
  passwordFlag = null;
}

const MESSAGES = {
  required: "Complete the check that shows you're a person, then try again.",
  failed: "We couldn't confirm that check. Reload the page and try again.",
  unavailable:
    "The check that protects sign-up is unavailable right now. Try again in a few minutes.",
} as const;

/** The password forms' "unavailable" words (the other two read the same everywhere). */
const PASSWORD_UNAVAILABLE =
  "The check that protects sign-in is unavailable right now. Try again in a few minutes.";

type Refusal = keyof typeof MESSAGES;

function refusal(kind: Refusal, unavailable: string = MESSAGES.unavailable): APIError {
  if (kind === "required")
    return coded.invalidArgument("identity_turnstile_required", MESSAGES.required);
  if (kind === "failed")
    return coded.permissionDenied("identity_turnstile_failed", MESSAGES.failed);
  return withCode(APIError.unavailable(unavailable), "identity_turnstile_unavailable");
}

/**
 * Check a token. Resolves `true` when it passed, `false` when enforcement is off (nothing was
 * asked); throws a coded refusal otherwise. `hostAllowed` says whether a hostname is one of ours.
 */
export async function checkTurnstile(opts: {
  token: unknown;
  action: TurnstileAction;
  remoteIp: string | null;
  hostAllowed: (hostname: string) => boolean;
  policy?: TurnstilePolicy;
}): Promise<boolean> {
  const policy = opts.policy ?? (await turnstilePolicy());
  if (!policy.enforce) return false;
  const token = typeof opts.token === "string" ? opts.token.trim() : "";
  if (!token) throw refusal("required");
  if (token.length > MAX_TOKEN_LENGTH) throw refusal("failed");
  const secret = testing.secret !== undefined ? testing.secret : turnstileSecret();
  if (!secret) {
    warn("turnstile is enforced but TurnstileSecretKey is not set; refusing (fail closed)");
    throw refusal("unavailable");
  }
  let verdict: TurnstileVerdict;
  try {
    verdict = await (testing.verifier ?? cloudflareVerifier)({
      secret,
      token,
      remoteIp: opts.remoteIp,
    });
  } catch (e) {
    warn("turnstile verification unavailable; refusing (fail closed)", {
      error: e instanceof Error ? e.message : String(e),
    });
    throw refusal("unavailable");
  }
  if (!verdict?.success) {
    warn("turnstile refused a token", { codes: (verdict?.["error-codes"] ?? []).slice(0, 5) });
    throw refusal("failed");
  }
  // The widget ran on one of our own hosts, for this very action: a token minted elsewhere (a
  // solver farm on another site key's page) or for another form is not a pass.
  if (verdict.action !== opts.action) throw refusal("failed");
  if (!verdict.hostname || !opts.hostAllowed(verdict.hostname.toLowerCase()))
    throw refusal("failed");
  return true;
}

// --- ACA-2952 wave 2: password sign-in and password reset --------------------------------------

const PASSWORD_FLAG_TTL_MS = 60_000;
let passwordFlag: { at: number; on: boolean } | null = null;

/**
 * Whether the password forms ask for a token (flag `identity.turnstile.passwordForms`, off
 * everywhere), kept 60 s in-process. Unreadable: the last reading, else off (password-turnstile-rule.ts).
 */
export async function passwordTurnstileEnforced(now = Date.now()): Promise<boolean> {
  if (testing.passwordForms !== null) return testing.passwordForms;
  if (passwordFlag && now - passwordFlag.at < PASSWORD_FLAG_TTL_MS) return passwordFlag.on;
  try {
    const on = passwordEnforcementFrom(
      await config.platformCapabilityFlag({ key: PASSWORD_TURNSTILE_FLAG }),
      passwordFlag?.on ?? null,
    );
    passwordFlag = { at: now, on };
    return on;
  } catch (e) {
    warn("password forms turnstile switch unreadable; the last reading applies, else off", {
      error: e instanceof Error ? e.message : String(e),
    });
    return passwordEnforcementFrom("unreadable", passwordFlag?.on ?? null);
  }
}

/** Cloudflare's siteverify for the pure decision (5 s; non-2xx throws). Never reached under `encore test`. */
async function siteverify(body: URLSearchParams) {
  const res = await fetch(TURNSTILE_VERIFY_URL, {
    method: "POST",
    body,
    signal: AbortSignal.timeout(5_000),
  });
  if (!res.ok) throw new Error(`siteverify answered ${res.status}`);
  return (await res.json()) as TurnstileVerdict;
}

/**
 * The gate for a password form: resolves when nothing was asked (switch off, a native or Ops
 * request) or the check passed; throws a coded refusal (`identity_turnstile_*`) otherwise.
 */
export async function requirePasswordTurnstile(opts: {
  token: unknown;
  action: PasswordTurnstileAction;
  /** The request's `Origin` header (absent: the native apps). */
  origin: string | null | undefined;
  opsOrigin: string | null | undefined;
  remoteIp: string | null;
  hostAllowed: (hostname: string) => boolean;
}): Promise<void> {
  const asked = passwordFormAsked({ origin: opts.origin, opsOrigin: opts.opsOrigin });
  if (!asked) return;
  const enforced = await passwordTurnstileEnforced();
  if (!enforced) return;
  const verifier = testing.verifier;
  const decision = await decidePasswordTurnstile({
    enforced,
    asked,
    token: opts.token,
    secret: testing.secret !== undefined ? testing.secret : turnstileSecret(),
    action: opts.action,
    remoteIp: opts.remoteIp,
    hostAllowed: opts.hostAllowed,
    verify: verifier
      ? async (body) =>
          verifier({
            secret: body.get("secret") ?? "",
            token: body.get("response") ?? "",
            remoteIp: body.get("remoteip"),
          })
      : siteverify,
  });
  if (decision.result !== "refused") return;
  warn("password form turnstile refused", {
    action: opts.action,
    reason: decision.reason,
    codes: decision.codes,
  });
  throw refusal(decision.refusal, PASSWORD_UNAVAILABLE);
}

/** A coded refusal as Better Auth's own error (its routes answer through Better Auth). */
function asAuthError(e: unknown): unknown {
  if (!(e instanceof APIError)) return e;
  return new AuthAPIError(AUTH_STATUS[e.code] ?? "FORBIDDEN", {
    code: errorCodeOf(e)?.toUpperCase(),
    message: e.message,
  });
}

const HOUR = 3_600_000;

/** Better Auth's status for an Encore error code (the magic-link route answers through Better Auth). */
const AUTH_STATUS: Record<
  string,
  "BAD_REQUEST" | "FORBIDDEN" | "TOO_MANY_REQUESTS" | "SERVICE_UNAVAILABLE"
> = {
  invalid_argument: "BAD_REQUEST",
  permission_denied: "FORBIDDEN",
  resource_exhausted: "TOO_MANY_REQUESTS",
  unavailable: "SERVICE_UNAVAILABLE",
};

/** The stable code (`identity_turnstile_failed`) an error built with `withCode` carries. */
function errorCodeOf(e: APIError): string | undefined {
  const fields = (e.details as { fields?: { field?: string; message?: string }[] } | undefined)
    ?.fields;
  return fields?.find((f) => f.field === ERROR_CODE_FIELD)?.message;
}

/**
 * The platform-wide ceiling on password sign-up attempts per hour (`POST /signup/account`). Taken
 * AFTER the per-address and per-network limits and the Turnstile check, and BEFORE the address
 * is looked up, so a refusal never depends on whether the address has an account. Fail closed:
 * a cache outage refuses. A refusal logs a warning (alert on "signup ceiling reached").
 */
export async function takeNewAccountSlot(
  policy?: TurnstilePolicy,
  now = Date.now(),
): Promise<void> {
  const p = policy ?? (await turnstilePolicy());
  const rule: RateLimitRule = {
    bucket: "signup-global",
    max: p.newAccountsPerHour,
    windowMs: HOUR,
  };
  try {
    await hit(signupAttempts, rule, "all", now, true);
  } catch (e) {
    warn("signup ceiling reached: password sign-ups are refused until the hour turns", {
      max: p.newAccountsPerHour,
    });
    throw e;
  }
}

/**
 * The platform-wide ceiling on magic links asked without a Turnstile check (the native apps), for
 * an address with no verified account. Resolves false when the hour's allowance is spent (and warns
 * so it can be alerted on); the caller then sends nothing and answers as usual. Fail closed.
 */
export async function takeNativeMagicLinkSlot(
  policy?: TurnstilePolicy,
  now = Date.now(),
): Promise<boolean> {
  const p = policy ?? (await turnstilePolicy());
  const rule: RateLimitRule = {
    bucket: "magic-native-global",
    max: p.nativeMagicLinksPerHour,
    windowMs: HOUR,
  };
  const d = await consume(signupAttempts, rule, "all", now, true);
  if (!d.allowed)
    warn("native magic-link ceiling reached: links to unverified addresses are dropped", {
      max: p.nativeMagicLinksPerHour,
    });
  return d.allowed;
}

const SIGN_UP_REFUSAL = "Create an account from the Academorix sign-up page.";

/**
 * Better Auth routes that guard sign-up for HTTP callers:
 *  - `/sign-in/magic-link`: a server-side call (no request: `registerAccount` asking for a link
 *    after it checked the token itself) is never asked. A request with an `Origin` is a browser: it
 *    must carry a token. One without is treated as native: not asked here; `sendMagicLink`
 *    (better-auth.ts) applies the ceiling.
 *  - `/sign-up/email`: Better Auth's own sign-up route would skip Turnstile, the ceiling and the
 *    nonce cookie, so an HTTP request to it is refused. Only server-side calls (`registerAccount`,
 *    `createUser`) have no request and keep working.
 *  - `/sign-in/email`, `/request-password-reset`, `/forget-password`, `/reset-password` (ACA-2952
 *    wave 2): while `identity.turnstile.passwordForms` is on, a browser request that is not from the
 *    Ops origin must carry a token for its form (`requirePasswordTurnstile`).
 */
export function turnstilePlugin(opts: {
  hostAllowed: (hostname: string) => boolean;
  /** The Ops origin (env-config `opsUrl`): not asked on the password forms (password-turnstile-rule.ts). */
  opsOrigin: () => string;
}) {
  return {
    id: "academorix-turnstile",
    hooks: {
      before: [
        {
          matcher: (ctx) => ctx.path === "/sign-up/email",
          handler: createAuthMiddleware(async (ctx) => {
            if (ctx.request)
              throw new AuthAPIError("FORBIDDEN", {
                code: "IDENTITY_SIGN_UP_USE_SIGNUP_ACCOUNT",
                message: SIGN_UP_REFUSAL,
              });
          }),
        },
        {
          matcher: (ctx) => ctx.path === "/sign-in/magic-link",
          handler: createAuthMiddleware(async (ctx) => {
            if (!ctx.request) return;
            // No Origin: treated as native, not asked (sendMagicLink counts it against the ceiling).
            if (!ctx.headers?.get("origin")) return;
            const policy = await turnstilePolicy({ whenUnknown: "default" });
            if (!policy.enforce) return;
            try {
              await checkTurnstile({
                token: (ctx.body as Record<string, unknown> | undefined)?.[TURNSTILE_BODY_FIELD],
                action: "magic-link",
                remoteIp: ctx.headers.get(CLIENT_IP_HEADER),
                hostAllowed: opts.hostAllowed,
                policy,
              });
            } catch (e) {
              throw asAuthError(e);
            }
          }),
        },
        {
          // ACA-2952 wave 2: password sign-in and Better Auth's own reset routes, from a browser.
          // A server-side call (the identity endpoints, which checked the token themselves) has
          // no request and is never asked twice.
          matcher: (ctx) => passwordTurnstileActionFor(ctx.path ?? "") !== null,
          handler: createAuthMiddleware(async (ctx) => {
            if (!ctx.request) return;
            const action = passwordTurnstileActionFor(ctx.path);
            if (!action) return;
            try {
              await requirePasswordTurnstile({
                token: (ctx.body as Record<string, unknown> | undefined)?.[TURNSTILE_BODY_FIELD],
                action,
                origin: ctx.headers?.get("origin"),
                opsOrigin: opts.opsOrigin(),
                remoteIp: ctx.headers?.get(CLIENT_IP_HEADER) ?? null,
                hostAllowed: opts.hostAllowed,
              });
            } catch (e) {
              throw asAuthError(e);
            }
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}
