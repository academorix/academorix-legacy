import { canonicalResource } from "../security/deputy-rules";

/*
 * The MCP server as an OAuth protected resource (ACA-2725). Pure: the endpoints pass the
 * environment and the request's facts.
 *
 * Where it lives. The API answers it at `<api>/mcp` in every environment, and that is the
 * authorization server's only resource (identity/oauth/config.ts `oauthResources`, ACA-3137
 * FLAG 6), so a token is issued for exactly that address (RFC 8707) and refused everywhere else.
 * `https://mcp.<apex>/mcp` becomes a second resource only once `mcp.academorix.com` has a DNS
 * record and a route; `resourceForHost` already picks the one a request's host names.
 *
 * What it publishes. RFC 9728 protected-resource metadata at
 * `/.well-known/oauth-protected-resource/mcp` (and at the bare well-known path, for clients that
 * look there first), and an RFC 6750 `WWW-Authenticate: Bearer` challenge on every 401 / 403 that
 * names that metadata (`resource_metadata`), the scopes, and why (`invalid_token`,
 * `insufficient_scope`). A client starts from the challenge, finds the authorization server
 * (`auth.<apex>`) and asks it for a token for this resource.
 *
 * What it accepts. A bearer token in the Authorization header only: never in the query string
 * (RFC 6750 §2.3 and MCP "Token Handling"), never a session cookie, never a pasted connector token.
 */

/** The endpoint path, on both hosts. */
export const MCP_PATH = "/mcp";
/** RFC 9728 §3: the well-known prefix; the resource's path is appended to it. */
export const PRM_PREFIX = "/.well-known/oauth-protected-resource";

/**
 * Environments where the MCP server answers at all. Production stays dark (every route answers
 * 404) until the AI day-1 switch-on gates are met: Oryx live, legal v1.0.2, the two role-gate
 * fixes, the privacy sign-off. Flip it together with `ai.oauth` and identity's discovery table;
 * each academy still needs `ai.mcp.server` on.
 */
export const MCP_SERVER_ON: Readonly<Record<"local" | "test" | "staging" | "production", boolean>> =
  {
    local: true,
    test: true,
    staging: true,
    production: false,
  };

export const mcpServerOn = (env: { name: keyof typeof MCP_SERVER_ON }): boolean =>
  MCP_SERVER_ON[env.name];

/** Whether an http:// loopback resource is allowed (local runs and tests only). */
export const loopbackAllowed = (env: { name: string }): boolean =>
  env.name === "local" || env.name === "test";

/**
 * The resource a request arrived at: the configured resource whose host is the request's host,
 * else the primary one. A host we don't serve never becomes a resource, so a forged Host header
 * can only pick another of our own addresses, and a token still has to name it exactly.
 */
export function resourceForHost(
  resources: readonly string[],
  host: string | undefined,
  opts: { loopback?: boolean } = {},
): string | null {
  const canonical = resources.flatMap((r) => {
    const c = canonicalResource(r, opts);
    return c ? [c] : [];
  });
  const want = (host ?? "").trim().toLowerCase();
  if (want) {
    const hit = canonical.find((r) => new URL(r).host === want);
    if (hit) return hit;
  }
  return canonical[0] ?? null;
}

/** RFC 9728 §3.1: the metadata address for a resource (the resource's path after the prefix). */
export function metadataUrl(resource: string): string {
  const u = new URL(resource);
  const path = u.pathname === "/" ? "" : u.pathname.replace(/\/+$/, "");
  return `${u.protocol}//${u.host}${PRM_PREFIX}${path}`;
}

/** RFC 9728 §2 protected-resource metadata. */
export interface ProtectedResourceMetadata {
  resource: string;
  authorization_servers: string[];
  scopes_supported: string[];
  bearer_methods_supported: ["header"];
  resource_name: string;
  resource_documentation?: string;
}

export function protectedResourceMetadata(input: {
  resource: string;
  issuer: string;
  scopes: readonly string[];
  documentation?: string | null;
}): ProtectedResourceMetadata {
  return {
    resource: input.resource,
    authorization_servers: [input.issuer],
    scopes_supported: [...input.scopes],
    bearer_methods_supported: ["header"],
    resource_name: "Academorix",
    ...(input.documentation ? { resource_documentation: input.documentation } : {}),
  };
}

/** Why a request was challenged (RFC 6750 §3.1); none = no credentials were sent at all. */
export type ChallengeError = "invalid_request" | "invalid_token" | "insufficient_scope";

/** A quoted-string value for an auth-param: no quote, backslash or control character survives. */
function quoted(v: string): string {
  let out = "";
  for (const ch of v) {
    const cp = ch.codePointAt(0) ?? 0;
    if (cp < 0x20 || cp === 0x7f || ch === '"' || ch === "\\") continue;
    out += ch;
  }
  return `"${out.slice(0, 300)}"`;
}

/**
 * The `WWW-Authenticate` value for a 401 or 403: `Bearer` with `resource_metadata` (RFC 9728 §5.1),
 * the scope a token needs (MCP "Scope Selection Strategy": all on a first challenge, the missing
 * one on a step-up), and the error with a short reason when credentials were sent.
 */
export function bearerChallenge(input: {
  resource: string;
  scopes?: readonly string[];
  error?: ChallengeError;
  description?: string;
}): string {
  const params: string[] = [`resource_metadata=${quoted(metadataUrl(input.resource))}`];
  if (input.scopes?.length) params.push(`scope=${quoted(input.scopes.join(" "))}`);
  if (input.error) params.push(`error=${quoted(input.error)}`);
  if (input.error && input.description)
    params.push(`error_description=${quoted(input.description)}`);
  return `Bearer ${params.join(", ")}`;
}

/** RFC 6750 §2.1 b64token. */
const TOKEN68 = /^[A-Za-z0-9\-._~+/]+=*$/;

/**
 * The bearer token in an Authorization header: null when there is none, `malformed` for anything
 * else that tries (another scheme, two values, a token with spaces, an oversized value).
 */
export function bearerToken(
  header: string | readonly string[] | undefined,
): string | null | "malformed" {
  if (header === undefined) return null;
  if (typeof header !== "string") return "malformed";
  const v = header.trim();
  if (!v) return null;
  const m = /^Bearer +(\S+)$/i.exec(v);
  if (!m) return "malformed";
  const token = m[1] ?? "";
  if (token.length > 4096 || !TOKEN68.test(token)) return "malformed";
  return token;
}

/**
 * Whether a request's query string carries a credential. Tokens never travel in a URL (they end
 * up in logs and history): such a request is refused before anything else is read.
 */
export function credentialInQuery(rawUrl: string | undefined): boolean {
  if (!rawUrl) return false;
  const q = rawUrl.indexOf("?");
  if (q < 0) return false;
  const params = new URLSearchParams(rawUrl.slice(q + 1));
  return ["access_token", "token", "bearer", "code"].some((k) => params.has(k));
}

/**
 * Streamable HTTP "Security Warning": an Origin header that is present must be acceptable, or the
 * request is refused with 403 (DNS rebinding). Clients that aren't browsers send none. A browser
 * origin must be https; http only for a loopback page in local runs and tests. `null` (a sandboxed
 * frame or a file) is never accepted.
 */
export function originAllowed(
  origin: string | readonly string[] | undefined,
  opts: { loopback?: boolean } = {},
): boolean {
  if (origin === undefined) return true;
  if (typeof origin !== "string") return false;
  const v = origin.trim();
  if (!v || v === "null") return false;
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    return false;
  }
  if (u.username || u.password || (u.pathname !== "/" && u.pathname !== "")) return false;
  if (u.protocol === "https:") return true;
  const loopback =
    u.hostname === "localhost" || u.hostname === "127.0.0.1" || u.hostname === "[::1]";
  return u.protocol === "http:" && opts.loopback === true && loopback;
}
