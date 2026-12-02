/*
 * Cloudflare Turnstile on the public AI (ACA-2952 wave f1), the pure part: no Encore import, so the
 * plain vitest file (public-turnstile-rule.test.ts) covers every decision. The Encore side (the
 * flag, the secrets, the siteverify call) is public-turnstile.ts.
 *
 * Where: `POST /assistant/public/help` (the landing's help chat, action `public-help`) and
 * `POST /assistant/public/docs-help` (the Help Centre Assistant, action `docs-help`). Both are open
 * to anyone, so each question a bot sends costs a model call: the check runs before the per-visitor
 * limit is taken and long before any model is asked.
 *
 * Switch: the global capability flag `ai.publicHelp.turnstile`, OFF in every environment (inert)
 * until the CTO has applied the widget (infra/cloudflare) and the owner has placed its two keys.
 * The keys are the ones the sign-up check already uses (`TurnstileSecretKey`, `TurnstileSiteKey`;
 * one widget for our own hosts, infra/cloudflare/turnstile.tf), read by NAME only.
 *
 * FAIL CLOSED (CTO brief, the AI path): while the switch is on, a missing token, a token that is
 * too long, a failed check, another form's `action`, a host that is not one of ours, an unreachable
 * Cloudflare, or a missing key all refuse. A flag that cannot be read counts as ON. The status
 * endpoints then say "off" while a key is missing, so the website hides the chat instead of
 * offering a form that can only fail.
 *
 * Never logs or returns the secret, the token or the visitor's address.
 */

export const PUBLIC_TURNSTILE_FLAG = "ai.publicHelp.turnstile";

/** The widget `action` each form renders with; siteverify echoes it back and it must match. */
export const PUBLIC_TURNSTILE_ACTIONS = {
  publicHelp: "public-help",
  docsHelp: "docs-help",
} as const;
export type PublicTurnstileAction =
  (typeof PUBLIC_TURNSTILE_ACTIONS)[keyof typeof PUBLIC_TURNSTILE_ACTIONS];

/** The body field the website's routes forward the widget's token in. */
export const PUBLIC_TURNSTILE_BODY_FIELD = "turnstileToken";
/** Cloudflare's tokens are at most 2048 characters. */
export const PUBLIC_TURNSTILE_TOKEN_MAX = 2048;

/** Cloudflare's server-side check. */
export const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/**
 * The hosts the public AI forms run on (apps/academorix/landing and apps/academorix/docs wrangler.jsonc routes), in every
 * environment: a token whose verdict names any other host (another site using a stolen site key,
 * an academy website) is refused. The widget's own domain list (infra/cloudflare) is the first
 * fence; this is the second.
 */
export const PUBLIC_AI_HOSTS: readonly string[] = [
  // production
  "academorix.com",
  "www.academorix.com",
  "help.academorix.com",
  "docs.academorix.com",
  // staging (Google Cloud) and staging-aws (academorix.online)
  "staging.academorix.com",
  "staging.help.academorix.com",
  "academorix.online",
  "www.academorix.online",
  "help.academorix.online",
];

/** Bare local hosts, accepted only on a local run (`next dev` against `encore run`). */
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);

/** Is `hostname` (a siteverify verdict's) one of the public AI's own hosts? */
export function isPublicAiHost(hostname: unknown, local = false): boolean {
  if (typeof hostname !== "string") return false;
  const h = hostname.trim().toLowerCase();
  if (!h) return false;
  if (local && LOCAL_HOSTS.has(h)) return true;
  return PUBLIC_AI_HOSTS.includes(h);
}

/**
 * The reserved "unset" value of a secret whose feature is off (ACA-2736, `services/platform/service-kit/
 * secret-sentinel.ts` once it lands): read exactly like an empty value. Exact match only: no
 * trim, no case folding. Applied here as well so the rule holds before and after that change.
 */
export const UNSET_SECRET = "unset";

/** A key's value when it is really set; undefined for none, empty or the exact `"unset"`. */
export function presentKey(v: string | null | undefined): string | undefined {
  if (!v || v === UNSET_SECRET) return undefined;
  return v;
}

/** A site key as the website may render it: Cloudflare's shape, else null (never echo junk). */
export function publicSiteKey(v: string | null | undefined): string | null {
  const k = presentKey(v);
  return k && /^[0-9A-Za-z_-]{8,128}$/.test(k) ? k : null;
}

/** The switch as read: the flag's answer, or ON when it could not be read (fail closed). */
export function enforcementFrom(read: { on: boolean } | "unreadable"): boolean {
  return read === "unreadable" ? true : read.on === true;
}

/**
 * What the status endpoints tell the website. `enabled` is the AI's own switch; while Turnstile is
 * enforced it also needs both keys, else the chat is hidden ("off" beats a form that can only
 * fail). `turnstileSiteKey` is sent only while the check is asked.
 */
export function publicStatus(input: {
  aiOn: boolean;
  enforce: boolean;
  siteKey: string | null | undefined;
  secret: string | null | undefined;
}): { enabled: boolean; turnstileSiteKey?: string } {
  if (!input.aiOn) return { enabled: false };
  if (!input.enforce) return { enabled: true };
  const siteKey = publicSiteKey(input.siteKey);
  if (!siteKey || !presentKey(input.secret)) return { enabled: false };
  return { enabled: true, turnstileSiteKey: siteKey };
}

/** What a siteverify answer carries (the fields we read). */
export interface TurnstileVerdict {
  success?: unknown;
  hostname?: unknown;
  action?: unknown;
  "error-codes"?: unknown;
}

export type TurnstileRefusal = "required" | "failed" | "unavailable";

/**
 * The checks before Cloudflare is asked: null when the token may be sent, else the refusal.
 * Order matters: no key is "unavailable" whatever the visitor sent (so a bot learns nothing).
 */
export function precheck(input: {
  token: unknown;
  secret: string | null | undefined;
}): { refusal: TurnstileRefusal } | { token: string; secret: string } {
  const secret = presentKey(input.secret);
  if (!secret) return { refusal: "unavailable" };
  const token = typeof input.token === "string" ? input.token.trim() : "";
  if (!token) return { refusal: "required" };
  if (token.length > PUBLIC_TURNSTILE_TOKEN_MAX) return { refusal: "failed" };
  return { token, secret };
}

/** Cloudflare's answer judged: null when it passed, else the refusal. */
export function judgeVerdict(
  verdict: TurnstileVerdict | null | undefined,
  action: PublicTurnstileAction,
  local = false,
): TurnstileRefusal | null {
  if (!verdict || typeof verdict !== "object" || verdict.success !== true) return "failed";
  // Minted for this very form, on one of our own hosts: a token from another form or another
  // site's page is not a pass.
  if (verdict.action !== action) return "failed";
  if (!isPublicAiHost(verdict.hostname, local)) return "failed";
  return null;
}

/** Cloudflare's error codes, at most five, only when they look like codes (for the warning log). */
export function verdictCodes(verdict: TurnstileVerdict | null | undefined): string[] {
  const codes = verdict && Array.isArray(verdict["error-codes"]) ? verdict["error-codes"] : [];
  return codes
    .filter((c): c is string => typeof c === "string" && /^[a-z0-9-]{1,64}$/.test(c))
    .slice(0, 5);
}

/**
 * The siteverify form body: the secret and the token only. The visitor's IP address is never sent
 * (`remoteip` is optional in Cloudflare's API; data minimisation, ACA-2952, 1 Dec 2026).
 *
 * @param input - the secret key and the widget token; neither is ever logged or returned.
 * @returns the `application/x-www-form-urlencoded` body for siteverify.
 */
export function verifyBody(input: { secret: string; token: string }): URLSearchParams {
  return new URLSearchParams({ secret: input.secret, response: input.token });
}

/** The words a refusal carries (the website shows its own words; these are for API callers). */
export const PUBLIC_TURNSTILE_MESSAGES: Record<TurnstileRefusal, string> = {
  required: "Complete the check that shows you're a person, then ask again.",
  failed: "We couldn't confirm that check. Reload the page and ask again.",
  unavailable: "The assistant is unavailable right now. Try again in a few minutes.",
};
