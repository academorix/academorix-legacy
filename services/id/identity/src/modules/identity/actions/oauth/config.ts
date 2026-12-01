import { AI_CONNECTOR_AREA_SCOPES } from "@academorix/domain";

import type { EnvConfig } from "../../../../../../../platform/service-kit/env-config";

/*
 * Where the authorization server lives and what it issues for (ACA-2714). Pure: the endpoints pass
 * `envConfig()`.
 *
 * The issuer is the sign-in host (`auth.academorix.com` in production; staging's sign-in host is its
 * console). That host is the console Worker, which serves the consent page itself at
 * `/oauth/authorize` and forwards the machine endpoints to the API (apps/academorix/console/src/worker/oauth-proxy.ts):
 *
 *   /.well-known/oauth-authorization-server  -> /oauth/metadata   (RFC 8414)
 *   /oauth/token, /oauth/register, /oauth/revoke, /oauth/jwks
 *
 * Local runs and `encore test` have no Worker in front: there the issuer is the API itself.
 *
 * The audiences (RFC 8707) are the MCP server's resource addresses (ACA-2725,
 * services/academorix/assistant/src/modules/ai_consent/functions/mcp/): its own host `mcp.<apex>/mcp`, where the environment has an
 * apex, and the same endpoint on the API (`<api>/mcp`: local runs, `encore test`, staging). A token
 * names exactly one of them and is refused everywhere else, the rest of the API included. The
 * session endpoint `/assistant/mcp` never takes these tokens (ACA-2726 retires it).
 */

/** The environments whose machine endpoints (metadata, registration, keys) answer at all. */
export const OAUTH_DISCOVERY_ON: Readonly<Record<EnvConfig["name"], boolean>> = {
  local: true,
  test: true,
  staging: true,
  // Production stays dark until the switch-on gates are met (Oryx live, legal v1.0.2, the
  // role-gate fixes, the privacy sign-off): flip this together with `ai.oauth` there.
  production: false,
};

/** Whether this environment serves the machine endpoints (every per-academy use checks `ai.oauth` too). */
export const oauthDiscoveryOn = (env: Pick<EnvConfig, "name">): boolean =>
  OAUTH_DISCOVERY_ON[env.name];

/**
 * The scopes the server knows: the connector area scopes (ACA-2716, `@academorix/domain`
 * ai-connector-scopes.ts). The v1 billing scopes belong to the pasted connector token only and are
 * never an OAuth scope.
 */
export const oauthScopeCatalogue = (): readonly string[] => AI_CONNECTOR_AREA_SCOPES;

const trim = (u: string) => u.replace(/\/+$/, "");

/** The issuer identifier (RFC 8414 §2): the sign-in host, or the API where no Worker fronts it. */
export function oauthIssuer(env: Pick<EnvConfig, "name" | "authUrl" | "apiBaseUrl">): string {
  return env.name === "local" || env.name === "test" ? trim(env.apiBaseUrl) : trim(env.authUrl);
}

/** The consent page: always the sign-in host's own page (the console in local runs). */
export const authorizationEndpoint = (env: Pick<EnvConfig, "authUrl">): string =>
  `${trim(env.authUrl)}/oauth/authorize`;

/** The resources a token may be issued for, primary first (the MCP host where there is one). */
export function oauthResources(
  env: Pick<EnvConfig, "apiBaseUrl" | "sessionCookieDomain">,
): string[] {
  const out: string[] = [];
  if (env.sessionCookieDomain) out.push(`https://mcp.${env.sessionCookieDomain}/mcp`);
  out.push(`${trim(env.apiBaseUrl)}/mcp`);
  return out;
}

/** RFC 8414 authorization server metadata. */
export function serverMetadata(env: Pick<EnvConfig, "name" | "authUrl" | "apiBaseUrl">) {
  const issuer = oauthIssuer(env);
  return {
    issuer,
    authorization_endpoint: authorizationEndpoint(env),
    token_endpoint: `${issuer}/oauth/token`,
    registration_endpoint: `${issuer}/oauth/register`,
    revocation_endpoint: `${issuer}/oauth/revoke`,
    jwks_uri: `${issuer}/oauth/jwks`,
    scopes_supported: [...oauthScopeCatalogue()],
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    token_endpoint_auth_methods_supported: ["none", "client_secret_basic", "client_secret_post"],
    revocation_endpoint_auth_methods_supported: [
      "none",
      "client_secret_basic",
      "client_secret_post",
    ],
    code_challenge_methods_supported: ["S256"],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
  };
}
