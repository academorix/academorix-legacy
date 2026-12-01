// Cloudflare Access token check for the Ops Worker (ACA-2141, part 3 of ACA-2139; owner steps in
// apps/academorix/docs/src/internal/runbooks/ops-access.md). Access stands in front of every Ops host and adds a signed JWT in
// `Cf-Access-Jwt-Assertion`. The Worker verifies it on EVERY request, so a path that reaches the Worker
// without passing Access (a misrouted host, a forgotten route) still gets nothing.
//
// Fails closed: when the check is on and the two values (the Access application's AUD tag and the team
// domain) are missing or malformed, every request answers 503, never "let it through". The check is off
// only where `ACCESS_MODE` is "off" in wrangler.jsonc (the dev Worker, which has no public address).
// The AUD tag and team domain are not passwords; they are synced from Infisical as Worker secrets
// (`packages/academorix/cli/src/core/scripts/secrets/sync-to-worker.sh operator ...`) and never kept in the repository.

export interface AccessEnv {
  /** "enforce" (default when unset) or "off" (dev only; no public address). */
  ACCESS_MODE?: string;
  /** The Access application's Audience (AUD) tag. */
  CF_ACCESS_AUD_OPS?: string;
  /** The AUD tag of a second application, only when `academorix.online` is in another Cloudflare account. */
  CF_ACCESS_AUD_OPS_ONLINE?: string;
  /** `<team>.cloudflareaccess.com`, host only. */
  CF_ACCESS_TEAM_DOMAIN?: string;
}

export type AccessDecision =
  | { ok: true; email: string | null }
  | { ok: false; status: 403 | 503; reason: string };

export const ACCESS_HEADER = "cf-access-jwt-assertion";
const TEAM_DOMAIN = /^[a-z0-9][a-z0-9-]*\.cloudflareaccess\.com$/;
const LEEWAY_SECONDS = 30;
const JWKS_TTL_MS = 10 * 60_000;
/** An unknown key id may mean a key rotation: refetch, but never more than once a minute. */
const JWKS_REFETCH_MS = 60_000;

interface Jwk {
  kid?: string;
  kty: string;
  n: string;
  e: string;
  alg?: string;
}
interface KeyCache {
  at: number;
  keys: Map<string, CryptoKey>;
}
const caches = new Map<string, KeyCache>();

/** Test hook: forget every fetched key. */
export function resetAccessKeys(): void {
  caches.clear();
}

const b64url = (s: string): Uint8Array<ArrayBuffer> => {
  const pad = "=".repeat((4 - (s.length % 4)) % 4);
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + pad);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};
const json = (s: string): unknown => JSON.parse(new TextDecoder().decode(b64url(s)));
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

async function loadKeys(
  team: string,
  f: typeof fetch,
  now: number,
  force: boolean,
): Promise<Map<string, CryptoKey>> {
  const held = caches.get(team);
  if (held && !force && now - held.at < JWKS_TTL_MS) return held.keys;
  if (held && force && now - held.at < JWKS_REFETCH_MS) return held.keys;
  const res = await f(`https://${team}/cdn-cgi/access/certs`);
  if (!res.ok) throw new Error(`access certs ${res.status}`);
  const body = (await res.json()) as { keys?: Jwk[] };
  const keys = new Map<string, CryptoKey>();
  for (const k of body.keys ?? []) {
    if (k.kty !== "RSA" || !k.kid) continue;
    keys.set(
      k.kid,
      await crypto.subtle.importKey(
        "jwk",
        { kty: "RSA", n: k.n, e: k.e, alg: "RS256", ext: true },
        { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
        false,
        ["verify"],
      ),
    );
  }
  caches.set(team, { at: now, keys });
  return keys;
}

/** The AUD tag this host must carry: the second application's for `*.academorix.online`, else the main one. */
export function audienceFor(host: string, env: AccessEnv): string | null {
  const online = host.toLowerCase().endsWith(".academorix.online");
  const aud =
    (online ? env.CF_ACCESS_AUD_OPS_ONLINE || env.CF_ACCESS_AUD_OPS : env.CF_ACCESS_AUD_OPS) ?? "";
  return aud.trim() || null;
}

/**
 * Check `Cf-Access-Jwt-Assertion` for this request. Pure but for the key fetch (`f`) and the clock (`nowMs`).
 * The reason text is for logs and tests only; the response body never carries it.
 */
export async function checkAccess(
  req: Request,
  env: AccessEnv,
  f: typeof fetch = fetch,
  nowMs: number = Date.now(),
): Promise<AccessDecision> {
  if ((env.ACCESS_MODE ?? "enforce").toLowerCase() === "off") return { ok: true, email: null };
  const team = (env.CF_ACCESS_TEAM_DOMAIN ?? "").trim().toLowerCase();
  const aud = audienceFor(new URL(req.url).hostname, env);
  if (!aud || !TEAM_DOMAIN.test(team))
    return { ok: false, status: 503, reason: "access check not configured" };
  return verifyAccessToken(req.headers.get(ACCESS_HEADER), { team, aud }, f, nowMs);
}

/** What a token must match: the team that signed it (`<team>.cloudflareaccess.com`) and one application's AUD. */
export interface AccessExpectation {
  team: string;
  aud: string;
  /** ACA-2928 break-glass: also require an `iat` that is a number and not in the future. */
  requireIat?: boolean;
}

/**
 * Verify one Access token (`Cf-Access-Jwt-Assertion`): RS256 against the team's certs (cached, `kid`
 * honoured, an unknown `kid` refetched at most once a minute), then issuer, audience, expiry, not-before
 * and, when asked, issued-at. Shared by the Ops check above and the maintenance break-glass application
 * (worker/break-glass.ts), which has its own AUD. Pure but for the key fetch (`f`) and the clock (`nowMs`).
 */
export async function verifyAccessToken(
  token: string | null,
  expect: AccessExpectation,
  f: typeof fetch = fetch,
  nowMs: number = Date.now(),
): Promise<AccessDecision> {
  const { team, aud } = expect;
  if (!token) return { ok: false, status: 403, reason: "no access token" };
  const parts = token.split(".");
  if (parts.length !== 3) return { ok: false, status: 403, reason: "malformed token" };
  let header: { alg?: string; kid?: string };
  let claims: {
    iss?: string;
    aud?: string | string[];
    exp?: number;
    nbf?: number;
    iat?: number;
    email?: string;
  };
  try {
    header = json(parts[0]!) as typeof header;
    claims = json(parts[1]!) as typeof claims;
  } catch {
    return { ok: false, status: 403, reason: "malformed token" };
  }
  // A token whose JSON is `null`, a number or an array is malformed, not an error page.
  if (!isObject(header) || !isObject(claims))
    return { ok: false, status: 403, reason: "malformed token" };
  if (header.alg !== "RS256" || !header.kid)
    return { ok: false, status: 403, reason: "unsupported token" };

  let keys: Map<string, CryptoKey>;
  try {
    keys = await loadKeys(team, f, nowMs, false);
    if (!keys.has(header.kid)) keys = await loadKeys(team, f, nowMs, true);
  } catch {
    // Cannot fetch the signing keys: fail closed, and say so as unavailable, not as a refusal.
    return { ok: false, status: 503, reason: "access keys unavailable" };
  }
  const key = keys.get(header.kid);
  if (!key) return { ok: false, status: 403, reason: "unknown key" };
  const valid = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    b64url(parts[2]!),
    new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
  );
  if (!valid) return { ok: false, status: 403, reason: "bad signature" };

  const now = Math.floor(nowMs / 1000);
  if (claims.iss !== `https://${team}`) return { ok: false, status: 403, reason: "wrong issuer" };
  const auds = Array.isArray(claims.aud) ? claims.aud : claims.aud ? [claims.aud] : [];
  if (!auds.includes(aud)) return { ok: false, status: 403, reason: "wrong audience" };
  if (typeof claims.exp !== "number" || claims.exp + LEEWAY_SECONDS < now)
    return { ok: false, status: 403, reason: "expired" };
  if (typeof claims.nbf === "number" && claims.nbf - LEEWAY_SECONDS > now)
    return { ok: false, status: 403, reason: "not yet valid" };
  if (expect.requireIat && (typeof claims.iat !== "number" || claims.iat - LEEWAY_SECONDS > now))
    return { ok: false, status: 403, reason: "bad issued-at" };
  return { ok: true, email: typeof claims.email === "string" ? claims.email : null };
}

/** The refusal a client sees: no reason, no detail, never cached. */
export function accessRefusal(d: Extract<AccessDecision, { ok: false }>): Response {
  return new Response(d.status === 503 ? "Ops is unavailable." : "Forbidden.", {
    status: d.status,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
  });
}
