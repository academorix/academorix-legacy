import { createHash, randomBytes } from "node:crypto";

/*
 * Connected assistants (ACA-518) — the pure parts of the OAuth 2.1 authorization server that
 * lets an external AI assistant (an MCP client) use the billing MCP tools (`POST /assistant/mcp`)
 * without a raw session token: discovery documents, client-registration checks, token shapes.
 * The endpoints are in `assistant-connect.ts`.
 *
 *   RFC 9728  /.well-known/oauth-protected-resource      the MCP endpoint names its AS
 *   RFC 8414  /.well-known/oauth-authorization-server    the AS's endpoints
 *   RFC 7591  POST /identity/oauth/register               public clients only (PKCE, no secret)
 *   RFC 7636  S256 only
 *   RFC 7009  POST /identity/oauth/revoke
 */

/** The one scope: the five billing tools, as the person. */
export const ASSISTANT_SCOPE = "billing";
export const ACCESS_PREFIX = "amxa_";
export const REFRESH_PREFIX = "amxr_";
export const CODE_TTL_MS = 5 * 60_000;
export const REQUEST_TTL_MS = 10 * 60_000;
export const ACCESS_TTL_S = 3600;
export const REFRESH_TTL_MS = 30 * 24 * 3_600_000;
export const MCP_PATH = "/assistant/mcp";

export const tokenHash = (s: string) => createHash("sha256").update(s).digest("base64url");
export const newSecret = (prefix = "") => `${prefix}${randomBytes(32).toString("base64url")}`;

/** The MCP endpoint's resource URL (the token audience). */
export const mcpResource = (apiBaseUrl: string) => `${apiBaseUrl}${MCP_PATH}`;

/** RFC 9728 protected-resource metadata for the MCP endpoint. */
export function protectedResourceMetadata(apiBaseUrl: string) {
  return {
    resource: mcpResource(apiBaseUrl),
    authorization_servers: [apiBaseUrl],
    scopes_supported: [ASSISTANT_SCOPE],
    bearer_methods_supported: ["header"],
    resource_name: "Academorix billing assistant",
  };
}

/** RFC 8414 authorization-server metadata. */
export function authorizationServerMetadata(apiBaseUrl: string) {
  return {
    issuer: apiBaseUrl,
    authorization_endpoint: `${apiBaseUrl}/identity/oauth/authorize`,
    token_endpoint: `${apiBaseUrl}/identity/oauth/token`,
    registration_endpoint: `${apiBaseUrl}/identity/oauth/register`,
    revocation_endpoint: `${apiBaseUrl}/identity/oauth/revoke`,
    scopes_supported: [ASSISTANT_SCOPE],
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    revocation_endpoint_auth_methods_supported: ["none"],
  };
}

/**
 * A redirect URI an assistant may register: https, or http on a loopback address (native apps,
 * RFC 8252 §7.3). No fragment, no credentials, at most 500 characters.
 */
export function redirectUriOk(raw: unknown): raw is string {
  if (typeof raw !== "string" || raw.length > 500) return false;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.hash || u.username || u.password) return false;
  if (u.protocol === "https:") return true;
  return u.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
}

export interface ClientRegistration {
  clientName: string;
  redirectUris: string[];
}

/** RFC 7591 request → the registration we keep, or the RFC error to answer. */
export function checkRegistration(
  body: Record<string, unknown>,
): ClientRegistration | { error: "invalid_redirect_uri" | "invalid_client_metadata"; why: string } {
  const uris = body.redirect_uris;
  if (!Array.isArray(uris) || uris.length === 0 || uris.length > 5)
    return { error: "invalid_redirect_uri", why: "redirect_uris: 1 to 5 URIs" };
  if (!uris.every(redirectUriOk))
    return { error: "invalid_redirect_uri", why: "redirect_uris must be https (or http loopback)" };
  const method = body.token_endpoint_auth_method;
  if (method !== undefined && method !== "none")
    return { error: "invalid_client_metadata", why: "only public clients (none) are supported" };
  const grants = body.grant_types;
  if (
    grants !== undefined &&
    (!Array.isArray(grants) ||
      grants.some((g) => g !== "authorization_code" && g !== "refresh_token"))
  )
    return {
      error: "invalid_client_metadata",
      why: "grant_types: authorization_code, refresh_token",
    };
  const name = typeof body.client_name === "string" ? body.client_name.trim().slice(0, 100) : "";
  return { clientName: name || "AI assistant", redirectUris: [...new Set(uris as string[])] };
}

/** `?code&state` (or `?error&state`) appended to a registered redirect URI. */
export function redirectWith(redirectUri: string, params: Record<string, string | null>): string {
  const u = new URL(redirectUri);
  for (const [k, v] of Object.entries(params)) if (v !== null) u.searchParams.set(k, v);
  return u.toString();
}

/** A request scope is acceptable when absent or exactly the billing scope. */
export const scopeOk = (scope: string | null | undefined) =>
  !scope || scope.split(/\s+/).every((s) => s === ASSISTANT_SCOPE);

/** `resource` (RFC 8707), when sent, must name the MCP endpoint. */
export const resourceOk = (resource: string | null | undefined, apiBaseUrl: string) =>
  !resource || resource.replace(/\/+$/, "") === mcpResource(apiBaseUrl);

/** The `WWW-Authenticate` value a 401 from the MCP endpoint carries (MCP authorization spec). */
export const mcpChallenge = (apiBaseUrl: string) =>
  `Bearer resource_metadata="${apiBaseUrl}/.well-known/oauth-protected-resource${MCP_PATH}"`;
