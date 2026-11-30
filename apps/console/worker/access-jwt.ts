// The staging console Worker's own check of the Cloudflare Access token (CTO, 27 Nov): before Dev
// tools' two prefixes are forwarded to the API (dev-tools-proxy.ts), the Worker verifies
// `Cf-Access-Jwt-Assertion` itself, against the one Access application it was configured with, and
// never relies on the edge alone. The API verifies the same token again (services/platform/service-kit/cf-access.ts).
//
// The checks, all of which must pass (WebCrypto only, no library):
//   - the header is `{ alg: "RS256", kid }`: no other algorithm (`none`, HS256 …) is ever tried;
//   - `kid` is one of the team's published keys at `https://<team>/cdn-cgi/access/certs` (held in
//     memory for a few minutes; an unknown `kid` refetches them, at most once a minute);
//   - the RS256 signature over `<header>.<payload>` is valid for that key;
//   - `iss` is exactly `https://<team>`, `aud` names the configured AUD tag;
//   - `exp` is in the future, `nbf` / `iat` are not, each with a small clock skew;
//   - it names a person (`email`) or a service token (`common_name`).
//
// FAIL CLOSED: no team or AUD configured (missing, empty, or the deploy's `__unset__` placeholder),
// a team that is not `<label>.cloudflareaccess.com`, a missing, oversized or malformed token, a key
// fetch that fails, or any check above: refused. The key URL is built from config only, never from
// the request. Nothing here logs or returns a token.

/**
 * The Worker vars this check reads: `CF_ACCESS_TEAM_DOMAIN` (wrangler.jsonc, env.staging and
 * env.staging-aws) and `CF_ACCESS_AUD`, which is never in wrangler.jsonc: the deploy passes it from
 * Infisical `/ci` (packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh, staging only).
 */
export interface AccessJwtConfig {
  /** `<team>.cloudflareaccess.com` (or `<team>`, or with `https://`). */
  teamDomain?: string;
  /** The Access application's Audience (AUD) tag the token must name. */
  aud?: string;
}

/** The value Infisical holds for a key nobody has filled yet (deploy-frontends.sh); means unset. */
export const UNSET_PLACEHOLDER = "__unset__";

/** A configured value, trimmed, or "" when it is missing, empty or the `__unset__` placeholder. */
function configured(value: string | undefined): string {
  const v = (value ?? "").trim();
  return v === UNSET_PLACEHOLDER ? "" : v;
}

export type AccessJwtResult =
  | { ok: true; email: string | null; commonName: string | null }
  | { ok: false; reason: string };

/** Seconds of clock difference allowed on `exp`, `nbf` and `iat`. */
export const CLOCK_SKEW_SECONDS = 30;
/** How long fetched keys are trusted before they are fetched again. */
const KEYS_TTL_MS = 5 * 60_000;
/** An unknown `kid` (a key rotation) refetches, but never more than once a minute. */
const KEYS_REFETCH_MS = 60_000;
const CERTS_TIMEOUT_MS = 5_000;
/** A real Access token is ~1 KB; anything far larger is refused unread. */
const MAX_TOKEN_LENGTH = 8192;
const TEAM_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const ACCESS_SUFFIX = ".cloudflareaccess.com";
const B64URL = /^[A-Za-z0-9_-]+$/;

/**
 * `https://<team>.cloudflareaccess.com` for a configured team domain, or null when it is unset or
 * anything but one DNS label under cloudflareaccess.com.
 */
export function accessTeamOrigin(teamDomain: string | undefined): string | null {
  let team = (teamDomain ?? "").trim().toLowerCase();
  if (team.startsWith("https://")) team = team.slice("https://".length);
  team = team.replace(/\/+$/, "");
  if (team.endsWith(ACCESS_SUFFIX)) team = team.slice(0, -ACCESS_SUFFIX.length);
  return TEAM_LABEL.test(team) ? `https://${team}${ACCESS_SUFFIX}` : null;
}

interface KeySet {
  at: number;
  keys: Map<string, CryptoKey>;
}
const keySets = new Map<string, KeySet>();
const inFlight = new Map<string, Promise<KeySet>>();

/** Tests: forget every fetched key. */
export function resetAccessKeys(): void {
  keySets.clear();
  inFlight.clear();
}

function b64urlBytes(s: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (s.length % 4)) % 4);
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + pad);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

function b64urlJson(s: string): Record<string, unknown> | null {
  const v: unknown = JSON.parse(new TextDecoder().decode(b64urlBytes(s)));
  return typeof v === "object" && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}

async function fetchKeys(origin: string, f: typeof fetch, nowMs: number): Promise<KeySet> {
  const res = await f(`${origin}/cdn-cgi/access/certs`, {
    signal: AbortSignal.timeout(CERTS_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`access certs ${res.status}`);
  const body = (await res.json()) as { keys?: unknown };
  const keys = new Map<string, CryptoKey>();
  for (const k of Array.isArray(body.keys) ? body.keys : []) {
    if (typeof k !== "object" || k === null) continue;
    const { kid, kty, n, e, alg, use } = k as Record<string, unknown>;
    if (kty !== "RSA" || typeof kid !== "string" || !kid) continue;
    if (typeof n !== "string" || typeof e !== "string") continue;
    if (alg !== undefined && alg !== "RS256") continue;
    if (use !== undefined && use !== "sig") continue;
    try {
      keys.set(
        kid,
        await crypto.subtle.importKey(
          "jwk",
          { kty: "RSA", n, e, alg: "RS256", ext: true },
          { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
          false,
          ["verify"],
        ),
      );
    } catch {
      // A key that won't import is skipped; a token naming it then fails as an unknown key.
    }
  }
  const set = { at: nowMs, keys };
  keySets.set(origin, set);
  return set;
}

/** The team's keys: from memory while fresh, else fetched (one fetch at a time per team). */
async function teamKeys(
  origin: string,
  f: typeof fetch,
  nowMs: number,
  refresh: boolean,
): Promise<Map<string, CryptoKey>> {
  const held = keySets.get(origin);
  if (held && nowMs - held.at < (refresh ? KEYS_REFETCH_MS : KEYS_TTL_MS)) return held.keys;
  let pending = inFlight.get(origin);
  if (!pending) {
    pending = fetchKeys(origin, f, nowMs).finally(() => inFlight.delete(origin));
    inFlight.set(origin, pending);
  }
  return (await pending).keys;
}

const refuse = (reason: string): AccessJwtResult => ({ ok: false, reason });

/**
 * Whether `token` is a valid Access token for `config` (see the header). Pure but for the key
 * fetch (`f`) and the clock (`nowMs`). The reason is for tests only; no client ever sees it.
 */
export async function verifyAccessJwt(
  token: string | null | undefined,
  config: AccessJwtConfig,
  f: typeof fetch = fetch,
  nowMs: number = Date.now(),
): Promise<AccessJwtResult> {
  const origin = accessTeamOrigin(configured(config.teamDomain));
  const aud = configured(config.aud);
  if (!origin || !aud) return refuse("not configured");

  const jwt = (token ?? "").trim();
  if (!jwt) return refuse("no token");
  if (jwt.length > MAX_TOKEN_LENGTH) return refuse("malformed token");
  const parts = jwt.split(".");
  if (parts.length !== 3 || !parts.every((p) => B64URL.test(p))) return refuse("malformed token");
  const [head, body, sig] = parts as [string, string, string];

  let header: Record<string, unknown> | null;
  let claims: Record<string, unknown> | null;
  try {
    header = b64urlJson(head);
    claims = b64urlJson(body);
  } catch {
    return refuse("malformed token");
  }
  if (!header || !claims) return refuse("malformed token");
  if (header.alg !== "RS256") return refuse("unsupported algorithm");
  if (typeof header.kid !== "string" || !header.kid) return refuse("no key id");
  const kid = header.kid;

  let key: CryptoKey | undefined;
  try {
    key = (await teamKeys(origin, f, nowMs, false)).get(kid);
    if (!key) key = (await teamKeys(origin, f, nowMs, true)).get(kid);
  } catch {
    return refuse("keys unavailable");
  }
  if (!key) return refuse("unknown key");

  let valid = false;
  try {
    valid = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      key,
      b64urlBytes(sig),
      new TextEncoder().encode(`${head}.${body}`),
    );
  } catch {
    valid = false;
  }
  if (!valid) return refuse("bad signature");

  if (claims.iss !== origin) return refuse("wrong issuer");
  const auds = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!auds.some((a) => typeof a === "string" && a === aud)) return refuse("wrong audience");

  const now = Math.floor(nowMs / 1000);
  const { exp, nbf, iat } = claims;
  if (typeof exp !== "number" || !Number.isFinite(exp)) return refuse("no expiry");
  if (exp + CLOCK_SKEW_SECONDS <= now) return refuse("expired");
  if (nbf !== undefined && (typeof nbf !== "number" || nbf - CLOCK_SKEW_SECONDS > now))
    return refuse("not yet valid");
  if (iat !== undefined && (typeof iat !== "number" || iat - CLOCK_SKEW_SECONDS > now))
    return refuse("issued in the future");

  const email = typeof claims.email === "string" && claims.email ? claims.email : null;
  const commonName =
    typeof claims.common_name === "string" && claims.common_name ? claims.common_name : null;
  if (!email && !commonName) return refuse("no identity");
  return { ok: true, email, commonName };
}
