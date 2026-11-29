/*
 * Shopify session tokens: the short-lived JWT App Bridge gives the page (`shopify.idToken()`).
 * HS256, signed with the app's client secret. A request to this Worker's /api/* is trusted only
 * when this check passes:
 *   - three parts, header alg HS256 (never "none", never another algorithm);
 *   - the signature matches (constant-time, crypto.subtle.verify);
 *   - exp is in the future and nbf is not, with a small clock allowance;
 *   - aud is this app's client id;
 *   - dest and iss are https addresses whose hosts end in myshopify.com or shopify.com, dest is a
 *     shop's own myshopify.com address, and an iss on a shop's address names the same shop.
 *   - dest is exactly `https://<shop>.myshopify.com` (no port, path or other case).
 * The result names the shop (its myshopify.com host); the Worker never takes the shop from a query,
 * and the address it stores for the shop must be that session shop's own (index.ts, connectRoute).
 */
import { base64ToBytes, hmacKey, utf8 } from "./bytes.ts";

export type SessionProblem =
  | "malformed"
  | "algorithm"
  | "signature"
  | "expired"
  | "not_yet_valid"
  | "audience"
  | "issuer"
  | "destination";

export class SessionTokenError extends Error {
  readonly code: SessionProblem;
  constructor(code: SessionProblem) {
    super(`session token refused: ${code}`);
    this.name = "SessionTokenError";
    this.code = code;
  }
}

export interface SessionClaims {
  iss: string;
  dest: string;
  aud: string;
  sub: string | null;
  exp: number;
  nbf: number;
  /** The shop's myshopify.com host, from dest. */
  shop: string;
}

export const SHOP_HOST = /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/;

/** A host Shopify serves: shopify.com, myshopify.com or any name under them. */
export const isShopifyHost = (host: string): boolean =>
  host === "shopify.com" ||
  host === "myshopify.com" ||
  host.endsWith(".shopify.com") ||
  host.endsWith(".myshopify.com");

export interface VerifyOptions {
  /** The app's client secret. */
  secret: string;
  /** The app's client id: the token's audience. */
  apiKey: string;
  /** Milliseconds since the epoch; tests pass their own. */
  now?: number;
  /** Seconds of clock difference allowed on exp and nbf. */
  leewaySeconds?: number;
}

function decodeJson(part: string): Record<string, unknown> | null {
  const bytes = base64ToBytes(part);
  if (!bytes) return null;
  try {
    const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    return value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function hostOf(address: unknown): string | null {
  if (typeof address !== "string") return null;
  try {
    const url = new URL(address);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    return url.hostname.toLowerCase();
  } catch {
    return null;
  }
}

export async function verifySessionToken(
  token: string,
  options: VerifyOptions,
): Promise<SessionClaims> {
  const parts = token.split(".");
  if (parts.length !== 3 || parts.some((p) => !p)) throw new SessionTokenError("malformed");
  const [head, body, signature] = parts as [string, string, string];

  const header = decodeJson(head);
  if (!header) throw new SessionTokenError("malformed");
  if (header.alg !== "HS256") throw new SessionTokenError("algorithm");

  const sig = base64ToBytes(signature);
  if (!sig) throw new SessionTokenError("malformed");
  const valid = await crypto.subtle.verify(
    "HMAC",
    await hmacKey(options.secret),
    sig,
    utf8(`${head}.${body}`),
  );
  if (!valid) throw new SessionTokenError("signature");

  const claims = decodeJson(body);
  if (!claims) throw new SessionTokenError("malformed");
  const { exp, nbf } = claims;
  if (typeof exp !== "number" || typeof nbf !== "number" || !Number.isFinite(exp + nbf))
    throw new SessionTokenError("malformed");

  const now = Math.floor((options.now ?? Date.now()) / 1000);
  const leeway = options.leewaySeconds ?? 10;
  if (exp + leeway <= now) throw new SessionTokenError("expired");
  if (nbf - leeway > now) throw new SessionTokenError("not_yet_valid");

  if (claims.aud !== options.apiKey) throw new SessionTokenError("audience");

  const destHost = hostOf(claims.dest);
  if (!destHost || !isShopifyHost(destHost) || !SHOP_HOST.test(destHost))
    throw new SessionTokenError("destination");
  // Shopify sends exactly `https://<shop>.myshopify.com`: no port, path, query or other case.
  if (claims.dest !== `https://${destHost}`) throw new SessionTokenError("destination");
  const issHost = hostOf(claims.iss);
  if (!issHost || !isShopifyHost(issHost)) throw new SessionTokenError("issuer");
  if (issHost.endsWith(".myshopify.com") && issHost !== destHost)
    throw new SessionTokenError("issuer");

  return {
    iss: String(claims.iss),
    dest: String(claims.dest),
    aud: options.apiKey,
    sub: typeof claims.sub === "string" ? claims.sub : null,
    exp,
    nbf,
    shop: destHost,
  };
}

/** The token from `Authorization: Bearer <token>`, or null. */
export function bearerToken(header: string | null): string | null {
  const m = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/.exec(header ?? "");
  return m?.[1] ?? null;
}
