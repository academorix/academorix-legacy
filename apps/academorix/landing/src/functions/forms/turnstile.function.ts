/**
 * Cloudflare Turnstile on the landing's contact form (ACA-2952 wave 2). Server only (the route
 * handler); pure apart from the one siteverify `fetch`, which is passed in, so a node test covers
 * every decision.
 *
 * Switch: the landing's own `CONTACT_TURNSTILE` (Worker var), OFF unless it is exactly `on`: inert
 * until the CTO has applied the widget (infra/cloudflare, action `contact` on the landing hosts)
 * and the owner has placed the keys. Turning it on is a deploy-config change (code), like
 * `CRM_HANDOFF`.
 *
 * Keys, by NAME only (the owner holds the values): the Worker secrets `TurnstileSecretKey` and
 * `TurnstileSiteKey`, the same names (and values) as the backend's Encore secrets, the way the
 * landing already reads `ResendApiKey`. The reserved value `unset` reads as missing (ACA-2736).
 * The site key is public: `GET /api/forms/contact` hands it to the form only while the check is on.
 *
 * FAIL CLOSED while on: a missing token, a token that is too long, a failed check, another form's
 * `action`, a host that is not one of the landing's, an unreachable Cloudflare or a missing secret
 * all refuse, before the message is validated or emailed. The other landing forms are not asked.
 *
 * Never logs or returns the secret or the token. The visitor's IP address is never sent to
 * siteverify (data minimisation, ACA-2952 / ACA-2981): the body is `siteverifyBody`, the secret and
 * the token only, the same contract as the backend's services/id/identity/src/modules/identity/actions/turnstile-siteverify.ts
 * (the landing Worker does not import service code).
 */
import type { FormKind } from "./schemas.function";

export const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/** The forms that ask for a token (only the contact message, wave 2). */
export const TURNSTILE_FORMS: readonly FormKind[] = ["contact"];

/** The widget `action` the contact form renders with; siteverify echoes it back. */
export const CONTACT_TURNSTILE_ACTION = "contact";

/** The body field the form sends its token in (stripped before the schema sees the values). */
export const TURNSTILE_BODY_FIELD = "turnstileToken";

/** Cloudflare's tokens are at most 2048 characters. */
export const TURNSTILE_TOKEN_MAX = 2048;

/**
 * The landing's own hosts in every environment (apps/academorix/landing wrangler.jsonc routes; the widget's
 * domain list in infra/cloudflare is the first fence, this is the second).
 */
export const LANDING_HOSTS: readonly string[] = [
  "academorix.com",
  "www.academorix.com",
  "staging.academorix.com",
  "academorix.online",
  "www.academorix.online",
];

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);

/** The reserved "unset" value of a secret whose feature is off (ACA-2736): read as missing. */
export const UNSET_SECRET = "unset";

/** A key's value when it is really set; undefined for none, empty or the exact `"unset"`. */
export function presentKey(v: string | null | undefined): string | undefined {
  if (!v || v === UNSET_SECRET) return undefined;
  return v;
}

/** A site key as the page may render it: Cloudflare's shape, else null (never echo junk). */
export function publicSiteKey(v: string | null | undefined): string | null {
  const k = presentKey(v);
  return k && /^[0-9A-Za-z_-]{8,128}$/.test(k) ? k : null;
}

/** What the handler reads from its environment (`process.env` on the Worker). */
export interface TurnstileEnv {
  CONTACT_TURNSTILE?: string;
  TurnstileSecretKey?: string;
  TurnstileSiteKey?: string;
  NODE_ENV?: string;
}

/** Whether `kind` asks for a token now: only the forms listed, only while the switch is `on`. */
export function turnstileAsked(kind: FormKind, env: TurnstileEnv): boolean {
  return TURNSTILE_FORMS.includes(kind) && env.CONTACT_TURNSTILE?.trim() === "on";
}

/**
 * What `GET /api/forms/contact` answers: the site key only while the check is on and both keys
 * are set (a form with no key would render nothing and could only be refused).
 */
export function turnstileStatus(kind: FormKind, env: TurnstileEnv): { turnstileSiteKey?: string } {
  if (!turnstileAsked(kind, env)) return {};
  const siteKey = publicSiteKey(env.TurnstileSiteKey);
  if (!siteKey || !presentKey(env.TurnstileSecretKey)) return {};
  return { turnstileSiteKey: siteKey };
}

/** Is `hostname` (a siteverify verdict's) one of the landing's own hosts? */
export function isLandingHost(hostname: unknown, local = false): boolean {
  if (typeof hostname !== "string") return false;
  const h = hostname.trim().toLowerCase();
  if (!h) return false;
  if (local && LOCAL_HOSTS.has(h)) return true;
  return LANDING_HOSTS.includes(h);
}

/** What a siteverify answer carries (the fields read here). */
export interface TurnstileVerdict {
  success?: unknown;
  hostname?: unknown;
  action?: unknown;
  "error-codes"?: unknown;
}

export type TurnstileRefusal = "required" | "failed" | "unavailable";

/** The error each refusal answers with, and its status. */
export const TURNSTILE_ANSWERS: Record<TurnstileRefusal, { error: string; status: number }> = {
  required: { error: "turnstile_required", status: 400 },
  failed: { error: "turnstile_failed", status: 403 },
  unavailable: { error: "turnstile_unavailable", status: 503 },
};

/**
 * The siteverify form body: `secret` and `response`, nothing else (no client address). The only
 * body the landing sends to Cloudflare; mirrors the backend's `siteverifyBody`.
 *
 * @param input - the secret key and the widget token; neither is ever logged or returned.
 * @returns the `application/x-www-form-urlencoded` body for `POST /turnstile/v0/siteverify`.
 */
export function siteverifyBody(input: { secret: string; token: string }): URLSearchParams {
  return new URLSearchParams({ secret: input.secret, response: input.token });
}

/** Posts the siteverify form; throws when Cloudflare can't be reached or answers non-2xx. */
export type Siteverify = (body: URLSearchParams) => Promise<TurnstileVerdict>;

/** The real call: Cloudflare's siteverify, 5 s. */
export const cloudflareSiteverify: Siteverify = async (body) => {
  const res = await fetch(TURNSTILE_VERIFY_URL, {
    method: "POST",
    body,
    signal: AbortSignal.timeout(5_000),
  });
  if (!res.ok) throw new Error(`siteverify answered ${res.status}`);
  return (await res.json()) as TurnstileVerdict;
};

/**
 * The check for one submission: null when nothing was asked or it passed, else the refusal.
 * It takes no client address, so none can reach Cloudflare. Never throws.
 */
export async function checkFormTurnstile(input: {
  kind: FormKind;
  token: unknown;
  env: TurnstileEnv;
  verify?: Siteverify;
}): Promise<TurnstileRefusal | null> {
  if (!turnstileAsked(input.kind, input.env)) return null;
  const secret = presentKey(input.env.TurnstileSecretKey);
  if (!secret) return "unavailable";
  const token = typeof input.token === "string" ? input.token.trim() : "";
  if (!token) return "required";
  if (token.length > TURNSTILE_TOKEN_MAX) return "failed";
  const body = siteverifyBody({ secret, token });
  let verdict: TurnstileVerdict;
  try {
    verdict = await (input.verify ?? cloudflareSiteverify)(body);
  } catch {
    return "unavailable";
  }
  if (!verdict || typeof verdict !== "object" || verdict.success !== true) return "failed";
  if (verdict.action !== CONTACT_TURNSTILE_ACTION) return "failed";
  const local = input.env.NODE_ENV !== "production";
  return isLandingHost(verdict.hostname, local) ? null : "failed";
}

/** The values without the token field, so the form's schema never sees it. */
export function withoutToken(body: unknown): unknown {
  if (!body || typeof body !== "object" || Array.isArray(body)) return body;
  if (!(TURNSTILE_BODY_FIELD in body)) return body;
  const { [TURNSTILE_BODY_FIELD]: _token, ...rest } = body as Record<string, unknown>;
  return rest;
}
