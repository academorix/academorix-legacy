import type { IncomingMessage, ServerResponse } from "node:http";

import { api } from "encore.dev/api";
import { config, identity } from "~encore/clients";

import type { AuthData } from "../../../../../../../platform/service-kit/auth-data";
import { envConfig } from "../../../../../../../platform/service-kit/env-config";
import {
  oauthIssuer,
  oauthResources,
  oauthScopeCatalogue,
} from "../../../../../../../id/identity/src/modules/identity/actions/oauth/config";
import { grantAcademyMatches } from "../security/deputy-rules";
import {
  INTERNAL_ERROR,
  MCP_CONSENT_REQUIRED,
  MCP_SERVER_OFF,
  parseMessage,
  protocolHeaderAccepted,
  rpcError,
  SERVER_OFF,
  INVALID_REQUEST,
} from "./protocol";
import {
  bearerChallenge,
  bearerToken,
  credentialInQuery,
  loopbackAllowed,
  mcpServerOn,
  originAllowed,
  protectedResourceMetadata,
  resourceForHost,
  type ChallengeError,
} from "./resource";
import { handleOAuthMcp, type OAuthSession } from "./server";

/*
 * The MCP server's HTTP side (ACA-2725): `https://mcp.<apex>/mcp` (and `<api>/mcp`), streamable
 * HTTP, OAuth only. Nothing here reads a session cookie, a pasted connector token, an
 * `X-Tenant-Hint` or any other header that could name an academy: the academy is the grant's.
 *
 *   POST /mcp                                     one JSON-RPC message (endpoint below)
 *   GET  /mcp, DELETE /mcp                        405: no server-sent stream, no sessions
 *   GET  /.well-known/oauth-protected-resource/mcp  RFC 9728 metadata (and the bare path)
 *
 * Every request, in order (each refusal answers before anything later is read):
 *
 *   1. dark in production (`MCP_SERVER_ON`): 404 for every route;
 *   2. a credential in the query string: 400;
 *   3. an Origin that isn't acceptable (DNS rebinding): 403;
 *   4. not POST: 405;
 *   5. no bearer token: 401 with the challenge (resource metadata and every scope); a malformed
 *      Authorization header: 400 invalid_request;
 *   6. a body that isn't JSON (Content-Type), an unsupported `MCP-Protocol-Version`, a body over
 *      64 KiB, invalid JSON-RPC: 415 / 400 / 413 / 400;
 *   7. identity's introspection for exactly the resource this request arrived at (signature,
 *      issuer, expiry, audience = this resource, not revoked, the grant live for its own academy,
 *      `ai.oauth` and the academy's AI switch on, the academy's region served here, the member
 *      still a member): anything else is 401 invalid_token, and so is an introspection whose
 *      member isn't the grant's person in the grant's academy;
 *   8. `ai.mcp.server` off for the grant's academy: 403;
 *   9. the message (server.ts); a call outside the grant's scopes answers 403 insufficient_scope.
 *
 * The token is sent to identity's introspection and nowhere else: the tools call the owning
 * services with the member's AuthData through Encore clients, never with the client's token
 * (threat CD, no token passthrough). It is never logged.
 */

/** The flag for the MCP server, per academy (off in production; staging: the demo academy only). */
export const MCP_SERVER_FLAG = "ai.mcp.server";
const MAX_BODY = 64 * 1024;

type Caller = AuthData & { tenantID: string; userID: string };

/** What other services answer, behind one object so tests can stand in for one of them. */
export const mcpEndpointDeps = {
  introspect: (token: string, resource: string) => identity.oauthIntrospect({ token, resource }),
  flagOn: async (a: AuthData): Promise<boolean> =>
    (await config.capabilityFlag({ key: MCP_SERVER_FLAG }, { authData: a })).on,
};

/** A request as the handler reads it (the raw endpoint passes Node's; tests pass their own). */
export interface McpHttpRequest {
  method: string;
  url: string;
  headers: Readonly<Record<string, string | readonly string[] | undefined>>;
  body: () => Promise<string>;
}

export interface McpHttpResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
}

const JSON_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
} as const;

const respond = (
  status: number,
  body: unknown,
  extra: Record<string, string> = {},
): McpHttpResponse => ({
  status,
  headers: { ...JSON_HEADERS, ...extra },
  body: body === null ? "" : JSON.stringify(body),
});

const header = (h: McpHttpRequest["headers"], name: string): string | undefined => {
  const v = h[name];
  return typeof v === "string" ? v : undefined;
};

/** The resource this request arrived at, from our own list only (resource.ts). */
function requestResource(h: McpHttpRequest["headers"]): string | null {
  const env = envConfig();
  return resourceForHost(oauthResources(env), header(h, "host"), {
    loopback: loopbackAllowed(env),
  });
}

/** A 401 / 400 / 403 with the Bearer challenge for this resource. */
function challenged(
  status: 400 | 401 | 403,
  resource: string,
  opts: { error?: ChallengeError; description?: string; scopes?: readonly string[] },
  body: unknown = { error: opts.error ?? "unauthorized" },
): McpHttpResponse {
  return respond(status, body, {
    "WWW-Authenticate": bearerChallenge({
      resource,
      ...(opts.scopes ? { scopes: opts.scopes } : {}),
      ...(opts.error ? { error: opts.error } : {}),
      ...(opts.description ? { description: opts.description } : {}),
    }),
  });
}

/** Why a token was not accepted, in words a client may show (never whose or which academy). */
const REFUSAL_WORDS: Readonly<Record<string, string>> = {
  invalid_token: "The access token is not valid.",
  wrong_audience: "The access token was issued for another resource.",
  token_revoked: "The access token was revoked or has expired.",
  consent_missing: "The connection no longer exists.",
  grant_revoked: "The connection was removed.",
  grant_expired: "The connection expired; connect again.",
  not_member: "The person is no longer a member of the academy.",
  wrong_academy: "The access token does not belong to this academy.",
  switch_off: "Outside assistants are switched off for this academy.",
  region_unknown: "The academy's data is not served here.",
  scope_missing: "The connection doesn't allow this.",
};

/** The member a live introspection names, or null when it is inconsistent in any way. */
function sessionFrom(
  r: Awaited<ReturnType<typeof mcpEndpointDeps.introspect>>,
): OAuthSession | null {
  const a = r.authData;
  if (!r.active || !a || !r.tenantId || !r.userId || !r.grantId || !r.clientId) return null;
  // One academy per grant (threat CD): the member's AuthData is the grant's academy and person.
  if (!grantAcademyMatches({ tenantId: r.tenantId }, a.tenantID)) return null;
  if (a.userID !== r.userId || a.operator || a.actingFor) return null;
  const tenantID = a.tenantID;
  const userID = a.userID;
  if (!tenantID || !userID) return null;
  const caller: Caller = { ...a, tenantID, userID };
  return {
    a: caller,
    grantId: r.grantId,
    // ACA-2895: the client identity registered for the grant, and its registration's origins.
    clientId: r.clientId,
    clientOrigins: [...(r.clientOrigins ?? [])],
    scopes: [...r.scopes],
    // ACA-2715: the academy's write step-up for this grant (null = unread, so required).
    writeStepUp: r.writeStepUp ? { required: r.writeStepUp.required } : null,
  };
}

/** One request to `/mcp` → its answer (see the file comment for the order). */
export async function serveMcp(req: McpHttpRequest): Promise<McpHttpResponse> {
  const env = envConfig();
  if (!mcpServerOn(env)) return respond(404, { error: "not_found" });
  const resource = requestResource(req.headers);
  if (!resource) return respond(503, { error: "temporarily_unavailable" });
  if (credentialInQuery(req.url))
    return challenged(400, resource, {
      error: "invalid_request",
      description: "Send the token in the Authorization header, never in the address.",
    });
  if (!originAllowed(req.headers.origin, { loopback: loopbackAllowed(env) }))
    return respond(403, { error: "origin_not_allowed" });
  if (req.method !== "POST")
    return respond(405, { error: "method_not_allowed" }, { Allow: "POST" });
  const scopes = oauthScopeCatalogue();
  const token = bearerToken(req.headers.authorization);
  if (token === null) return challenged(401, resource, { scopes });
  if (token === "malformed")
    return challenged(400, resource, {
      error: "invalid_request",
      description: "Send one Bearer token in the Authorization header.",
    });
  const contentType = header(req.headers, "content-type") ?? "";
  if (!/^application\/json\b/i.test(contentType.trim()))
    return respond(415, rpcError(null, INVALID_REQUEST, "Send application/json"));
  if (!protocolHeaderAccepted(req.headers["mcp-protocol-version"]))
    return respond(400, rpcError(null, INVALID_REQUEST, "Unsupported MCP-Protocol-Version"));
  let body: string;
  try {
    body = await req.body();
  } catch {
    return respond(413, rpcError(null, INVALID_REQUEST, "Request too large"));
  }
  if (Buffer.byteLength(body, "utf8") > MAX_BODY)
    return respond(413, rpcError(null, INVALID_REQUEST, "Request too large"));
  const parsed = parseMessage(body);
  if (parsed.kind === "invalid") return respond(parsed.status, parsed.error);

  let introspection: Awaited<ReturnType<typeof mcpEndpointDeps.introspect>>;
  try {
    introspection = await mcpEndpointDeps.introspect(token, resource);
  } catch {
    return respond(503, rpcError(null, INTERNAL_ERROR, "Temporarily unavailable"));
  }
  const session = sessionFrom(introspection);
  if (!session) {
    const why = introspection.refusal ?? "invalid_token";
    return challenged(
      401,
      resource,
      {
        error: "invalid_token",
        description: REFUSAL_WORDS[why] ?? "The access token is not valid.",
      },
      { error: "invalid_token" },
    );
  }
  if (!(await mcpEndpointDeps.flagOn(session.a).catch(() => false)))
    return respond(403, rpcError(null, MCP_SERVER_OFF, SERVER_OFF));
  if (parsed.kind === "response") return respond(202, null);

  const answer = await handleOAuthMcp(session, parsed.msg);
  if (answer.stepUpScope)
    return challenged(
      403,
      resource,
      {
        error: "insufficient_scope",
        description: "Connect again and allow this.",
        scopes: [...new Set([...session.scopes, answer.stepUpScope])],
      },
      answer.response ?? rpcError(null, MCP_CONSENT_REQUIRED, "insufficient_scope"),
    );
  if (!answer.response) return respond(202, null);
  return respond(200, answer.response);
}

/** The RFC 9728 metadata for the resource this request arrived at (404 where the server is dark). */
export function serveMetadata(headers: McpHttpRequest["headers"]): McpHttpResponse {
  const env = envConfig();
  if (!mcpServerOn(env)) return respond(404, { error: "not_found" });
  const resource = requestResource(headers);
  if (!resource) return respond(503, { error: "temporarily_unavailable" });
  return {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=300",
      "Access-Control-Allow-Origin": "*",
    },
    body: JSON.stringify(
      protectedResourceMetadata({
        resource,
        issuer: oauthIssuer(env),
        scopes: oauthScopeCatalogue(),
      }),
    ),
  };
}

async function readBody(req: IncomingMessage): Promise<string> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const c of req) {
    const b = Buffer.isBuffer(c) ? c : Buffer.from(String(c));
    size += b.length;
    if (size > MAX_BODY) throw new Error("too large");
    chunks.push(b);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function write(res: ServerResponse, out: McpHttpResponse): void {
  res.writeHead(out.status, out.headers);
  res.end(out.body);
}

const fromNode = (req: IncomingMessage): McpHttpRequest => ({
  method: (req.method ?? "GET").toUpperCase(),
  url: req.url ?? "/",
  headers: req.headers,
  body: () => readBody(req),
});

/** `/mcp` — the MCP endpoint for outside assistants (OAuth bearer tokens only; mcp/endpoint.ts). */
export const mcpServer = api.raw(
  { expose: true, auth: false, method: "*", path: "/mcp", sensitive: true },
  async (req, res) => write(res, await serveMcp(fromNode(req))),
);

/** RFC 9728 protected-resource metadata for `/mcp`. */
export const mcpResourceMetadata = api.raw(
  {
    expose: true,
    auth: false,
    method: "GET",
    path: "/.well-known/oauth-protected-resource/mcp",
    sensitive: true,
  },
  async (req, res) => write(res, serveMetadata(req.headers)),
);

/** The same metadata at the bare well-known path (clients that look there first). */
export const mcpResourceMetadataRoot = api.raw(
  {
    expose: true,
    auth: false,
    method: "GET",
    path: "/.well-known/oauth-protected-resource",
    sensitive: true,
  },
  async (req, res) => write(res, serveMetadata(req.headers)),
);
