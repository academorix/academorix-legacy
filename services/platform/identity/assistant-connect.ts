import type { IncomingMessage, ServerResponse } from "node:http";

import { fromPublicId, toPublicId, tryFromPublicId, uuidv7 } from "@academorix/db";
import { api, APIError } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { settings, tenancy } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { caller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { hitIp, type RateLimitRule } from "../../lib/rate-limit";
import { envConfig } from "../../lib/env-config";
import {
  ACCESS_PREFIX,
  ACCESS_TTL_S,
  ASSISTANT_SCOPE,
  authorizationServerMetadata,
  checkRegistration,
  CODE_TTL_MS,
  mcpResource,
  newSecret,
  protectedResourceMetadata,
  redirectWith,
  REFRESH_PREFIX,
  REFRESH_TTL_MS,
  REQUEST_TTL_MS,
  resourceOk,
  scopeOk,
  tokenHash,
} from "./assistant-oauth";
import { authDataFor } from "./auth";
import { recordAudit } from "./audit-publish";
import { signupAttempts } from "./cache";
import { pkceMatches } from "./custom-host-sign-in";
import { db } from "./db";
import { membershipOf } from "./membership-store";

/*
 * Connected assistants (spec 058 E.42 follow-up, ACA-518): a family connects an external AI
 * assistant (an MCP client — Claude, ChatGPT, …) to the billing MCP tools with OAuth 2.1 +
 * PKCE, scoped to those tools, consented, revocable and audited.
 *
 *   GET  /.well-known/oauth-protected-resource[/assistant/mcp]   RFC 9728 (public)
 *   GET  /.well-known/oauth-authorization-server                 RFC 8414 (public)
 *   POST /identity/oauth/register        RFC 7591 dynamic registration, public clients (public)
 *   GET  /identity/oauth/authorize       checks the request, parks it 10 min, sends the browser
 *                                        to the console's consent page (public)
 *   GET  /identity/assistant-connect/:request          the consent page's facts (signed in)
 *   POST /identity/assistant-connect/:request/decide   allow → one-time code; deny (signed in)
 *   POST /identity/oauth/token           code + PKCE verifier, or refresh (rotated) (public)
 *   POST /identity/oauth/revoke          RFC 7009 (public)
 *   GET  /identity/assistant-connections               the caller's connections (signed in)
 *   PUT  /identity/assistant-connections/:id/revoke    revoke one (signed in)
 *   POST /internal/identity/assistant-auth             access token → AuthData (insights MCP)
 *
 * A token is not a session: the authHandler refuses `amxa_` (auth.ts), so it works only where
 * the MCP endpoint resolves it here — the person's own AuthData in the consented academy, re-
 * checked per call (membership, `security.assistants.connect`, not revoked). The consent is the
 * person's own: never inside an Impersonation Session. Connect and revoke are audited.
 */

const PUBLIC_LIMIT = {
  bucket: "assistant-oauth-ip",
  max: 30,
  windowMs: 60_000,
} as const satisfies RateLimitRule;
const MAX_BODY = 16 * 1024;
const SETTING = "security.assistants.connect";

/** Whether the academy lets families connect assistants (fails closed). */
export async function assistantsAllowed(tenantId: string): Promise<boolean> {
  try {
    const r = await settings.tenantValues({ tenantIds: [tenantId], keys: [SETTING] });
    return r.tenants.find((t) => t.tenantId === tenantId)?.values[SETTING] !== false;
  } catch (e) {
    warn("assistant setting unavailable; refusing", { error: String(e) });
    return false;
  }
}

// --- raw-endpoint plumbing --------------------------------------------------------------------

const JSON_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "private, no-store",
  Pragma: "no-cache",
};

function send(
  res: ServerResponse,
  status: number,
  body: unknown,
  extra: Record<string, string> = {},
) {
  res.writeHead(status, { ...JSON_HEADERS, ...extra });
  res.end(JSON.stringify(body));
}

const oauthError = (res: ServerResponse, status: number, error: string, why?: string) =>
  send(res, status, { error, ...(why ? { error_description: why } : {}) });

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const c of req) {
    const b = Buffer.isBuffer(c) ? c : Buffer.from(c as string);
    size += b.length;
    if (size > MAX_BODY) throw new Error("too large");
    chunks.push(b);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw) return {};
  // The token and revoke endpoints are form-encoded (RFC 6749 §4.1.3); registration is JSON.
  if ((req.headers["content-type"] ?? "").includes("application/x-www-form-urlencoded"))
    return Object.fromEntries(new URLSearchParams(raw));
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
    throw new Error("not an object");
  return parsed as Record<string, unknown>;
}

const field = (b: Record<string, unknown>, k: string) =>
  typeof b[k] === "string" ? (b[k] as string) : "";

/** IP rate limit for the public endpoints; false = 429 already sent. */
async function limited(res: ServerResponse): Promise<boolean> {
  try {
    await hitIp(signupAttempts, PUBLIC_LIMIT);
    return false;
  } catch {
    send(res, 429, { error: "slow_down" }, { "Retry-After": "60" });
    return true;
  }
}

const api_ = () => envConfig().apiBaseUrl;

// --- discovery ---------------------------------------------------------------------------------

export const oauthProtectedResource = api.raw(
  { expose: true, auth: false, method: "GET", path: "/.well-known/oauth-protected-resource" },
  async (_req, res) =>
    send(res, 200, protectedResourceMetadata(api_()), { "Cache-Control": "public, max-age=3600" }),
);

export const oauthProtectedResourceMcp = api.raw(
  {
    expose: true,
    auth: false,
    method: "GET",
    path: "/.well-known/oauth-protected-resource/assistant/mcp",
  },
  async (_req, res) =>
    send(res, 200, protectedResourceMetadata(api_()), { "Cache-Control": "public, max-age=3600" }),
);

export const oauthAuthorizationServer = api.raw(
  { expose: true, auth: false, method: "GET", path: "/.well-known/oauth-authorization-server" },
  async (_req, res) =>
    send(res, 200, authorizationServerMetadata(api_()), {
      "Cache-Control": "public, max-age=3600",
    }),
);

// --- registration ------------------------------------------------------------------------------

export const oauthRegister = api.raw(
  { expose: true, auth: false, method: "POST", path: "/identity/oauth/register" },
  async (req, res) => {
    if (await limited(res)) return;
    let body: Record<string, unknown>;
    try {
      body = await readBody(req);
    } catch {
      return oauthError(res, 400, "invalid_client_metadata", "send a JSON object");
    }
    const r = checkRegistration(body);
    if ("error" in r) return oauthError(res, 400, r.error, r.why);
    const clientId = newSecret("amxc_").slice(0, 40);
    await db.exec`
      INSERT INTO assistant_clients (client_id, client_name, redirect_uris)
      VALUES (${clientId}, ${r.clientName}, ${r.redirectUris})`;
    // Housekeeping: a registration nobody connected within 30 days is dropped.
    await db.exec`
      DELETE FROM assistant_clients c WHERE c.created_at < now() - interval '30 days'
        AND NOT EXISTS (SELECT 1 FROM assistant_connections x WHERE x.client_id = c.client_id)`;
    send(res, 201, {
      client_id: clientId,
      client_id_issued_at: Math.floor(Date.now() / 1000),
      client_name: r.clientName,
      redirect_uris: r.redirectUris,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      scope: ASSISTANT_SCOPE,
    });
  },
);

// --- authorize ---------------------------------------------------------------------------------

async function clientOf(clientId: string) {
  if (!clientId) return null;
  return db.queryRow<{ client_id: string; client_name: string; redirect_uris: string[] }>`
    SELECT client_id, client_name, redirect_uris FROM assistant_clients WHERE client_id = ${clientId}`;
}

function plain(res: ServerResponse, status: number, text: string) {
  res.writeHead(status, {
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(text);
}

export const oauthAuthorize = api.raw(
  { expose: true, auth: false, method: "GET", path: "/identity/oauth/authorize" },
  async (req, res) => {
    if (await limited(res)) return;
    const q = new URL(req.url ?? "/", "http://x").searchParams;
    const client = await clientOf(q.get("client_id") ?? "");
    const redirectUri = q.get("redirect_uri") ?? "";
    // Never redirect to an unregistered URI (RFC 6749 §4.1.2.1): answer here instead.
    if (!client)
      return plain(res, 400, "Unknown assistant (client_id). Connect it again from the assistant.");
    if (!client.redirect_uris.includes(redirectUri))
      return plain(res, 400, "This assistant's return address is not registered.");
    const state = q.get("state");
    const back = (error: string, why: string) => {
      res.writeHead(302, {
        Location: redirectWith(redirectUri, { error, error_description: why, state }),
        "Cache-Control": "no-store",
      });
      res.end();
    };
    if (q.get("response_type") !== "code") return back("unsupported_response_type", "code only");
    const challenge = q.get("code_challenge") ?? "";
    if (q.get("code_challenge_method") !== "S256" || !/^[A-Za-z0-9_-]{43}$/.test(challenge))
      return back("invalid_request", "PKCE S256 is required");
    if (!scopeOk(q.get("scope"))) return back("invalid_scope", `scope: ${ASSISTANT_SCOPE}`);
    if (!resourceOk(q.get("resource"), api_())) return back("invalid_target", "unknown resource");
    const request = newSecret();
    await db.exec`
      INSERT INTO assistant_auth_requests (request_hash, client_id, redirect_uri, code_challenge, state, expires_at)
      VALUES (${tokenHash(request)}, ${client.client_id}, ${redirectUri}, ${challenge},
              ${state?.slice(0, 500) ?? null}, ${new Date(Date.now() + REQUEST_TTL_MS)})`;
    await db.exec`DELETE FROM assistant_auth_requests WHERE expires_at < now() - interval '1 hour'`;
    res.writeHead(302, {
      Location: `${envConfig().consoleUrl}/connect/assistant?${new URLSearchParams({ request })}`,
      "Cache-Control": "no-store",
    });
    res.end();
  },
);

// --- consent (console) -------------------------------------------------------------------------

interface PendingRequest {
  client_id: string;
  client_name: string;
  redirect_uri: string;
  code_challenge: string;
  state: string | null;
}

async function pendingRequest(request: string): Promise<PendingRequest> {
  const r = await db.queryRow<PendingRequest>`
    SELECT r.client_id, c.client_name, r.redirect_uri, r.code_challenge, r.state
      FROM assistant_auth_requests r JOIN assistant_clients c ON c.client_id = r.client_id
     WHERE r.request_hash = ${tokenHash(request ?? "")} AND r.expires_at > now()`;
  if (!r)
    throw APIError.notFound("This connection request expired. Start again from the assistant.");
  return r;
}

/** The person consenting: their own session in an academy, never a support session. */
function consenter(): AuthData & { tenantID: string } {
  const a = caller();
  if (a.actingFor || a.method === "api_key" || a.method === "assistant")
    throw APIError.permissionDenied("Only the account holder can connect an assistant");
  if (!a.tenantID) throw APIError.failedPrecondition("Choose an academy first");
  return a as AuthData & { tenantID: string };
}

export interface AssistantConsentView {
  clientName: string;
  /** Where the browser returns (the assistant's host), shown so the person can check it. */
  redirectHost: string;
  academyName: string;
  /** The academy switched connecting off (Settings → Security). */
  allowed: boolean;
  scope: string;
}

export const assistantConsent = api(
  { expose: true, auth: true, method: "GET", path: "/identity/assistant-connect/:request" },
  async ({ request }: { request: string }): Promise<AssistantConsentView> =>
    guard(async () => {
      const a = consenter();
      const r = await pendingRequest(request);
      const [{ tenants }, allowed] = await Promise.all([
        tenancy.tenantSummaries({ ids: [a.tenantID] }),
        assistantsAllowed(a.tenantID),
      ]);
      return {
        clientName: r.client_name,
        redirectHost: new URL(r.redirect_uri).host,
        academyName: tenants[0]?.name ?? "",
        allowed,
        scope: ASSISTANT_SCOPE,
      };
    }),
);

export const decideAssistantConsent = api(
  { expose: true, auth: true, method: "POST", path: "/identity/assistant-connect/:request/decide" },
  async (req: { request: string; approve: boolean }): Promise<{ redirectTo: string }> =>
    guard(async () => {
      const a = consenter();
      const r = await pendingRequest(req.request);
      // The request is spent either way: a second decision needs a fresh authorize.
      await db.exec`DELETE FROM assistant_auth_requests WHERE request_hash = ${tokenHash(req.request)}`;
      if (!req.approve)
        return {
          redirectTo: redirectWith(r.redirect_uri, {
            error: "access_denied",
            error_description: "The person said no",
            state: r.state,
          }),
        };
      if (!(await assistantsAllowed(a.tenantID)))
        throw APIError.failedPrecondition("This academy doesn't allow connecting assistants");
      const code = newSecret();
      const id = uuidv7();
      await db.exec`
        INSERT INTO assistant_connections (id, user_id, tenant_id, client_id, client_name, scope,
          redirect_uri, code_hash, code_challenge, code_expires_at)
        VALUES (${id}, ${fromPublicId("user", a.userID)}, ${a.tenantID}, ${r.client_id}, ${r.client_name},
          ${ASSISTANT_SCOPE}, ${r.redirect_uri}, ${tokenHash(code)}, ${r.code_challenge},
          ${new Date(Date.now() + CODE_TTL_MS)})`;
      // Never-exchanged codes are useless after an hour.
      await db.exec`
        DELETE FROM assistant_connections
         WHERE connected_at IS NULL AND code_expires_at < now() - interval '1 hour'`;
      await recordAudit(a, a.tenantID, {
        action: "assistant_connection.created",
        scopePath: a.grantedPaths[0]?.split(".")[0] ?? "root",
        target: {
          type: "assistant_connection",
          id: toPublicId("assistantConnection", id),
          label: r.client_name,
        },
        changes: [
          { field: "scope", after: ASSISTANT_SCOPE, class: "public" },
          { field: "redirectHost", after: new URL(r.redirect_uri).host, class: "public" },
        ],
      });
      return { redirectTo: redirectWith(r.redirect_uri, { code, state: r.state }) };
    }),
);

// --- token -------------------------------------------------------------------------------------

interface Issued {
  access_token: string;
  token_type: "Bearer";
  expires_in: number;
  refresh_token: string;
  scope: string;
}

async function issue(id: string, rotateFrom: string | null): Promise<Issued> {
  const access = newSecret(ACCESS_PREFIX);
  const refresh = newSecret(REFRESH_PREFIX);
  await db.exec`
    UPDATE assistant_connections
       SET access_hash = ${tokenHash(access)},
           access_expires_at = ${new Date(Date.now() + ACCESS_TTL_S * 1000)},
           refresh_hash = ${tokenHash(refresh)},
           prev_refresh_hash = ${rotateFrom},
           refresh_expires_at = ${new Date(Date.now() + REFRESH_TTL_MS)},
           connected_at = COALESCE(connected_at, now())
     WHERE id = ${id}`;
  return {
    access_token: access,
    token_type: "Bearer",
    expires_in: ACCESS_TTL_S,
    refresh_token: refresh,
    scope: ASSISTANT_SCOPE,
  };
}

/** Still a member of the academy, and the academy still allows assistants. */
async function stillAllowed(userUuid: string, tenantId: string): Promise<boolean> {
  return (
    Boolean(await membershipOf(toPublicId("user", userUuid), tenantId)) &&
    (await assistantsAllowed(tenantId))
  );
}

const revokeRow = (id: string) =>
  db.exec`UPDATE assistant_connections SET revoked_at = now(), access_hash = NULL, refresh_hash = NULL,
            code_hash = NULL WHERE id = ${id} AND revoked_at IS NULL`;

/** The token endpoint's grant handling, exported for tests. */
export async function tokenGrant(
  body: Record<string, string>,
): Promise<{ ok: true; body: Issued } | { ok: false; error: string; why: string }> {
  const bad = (why: string) => ({ ok: false as const, error: "invalid_grant", why });
  const clientId = body.client_id ?? "";
  if (body.grant_type === "authorization_code") {
    // Burnt on the first attempt, right or wrong.
    const row = await db.queryRow<{
      id: string;
      client_id: string;
      redirect_uri: string;
      code_challenge: string;
      user_id: string;
      tenant_id: string;
    }>`
      UPDATE assistant_connections SET code_hash = NULL
       WHERE code_hash = ${tokenHash(body.code ?? "")} AND code_expires_at > now() AND revoked_at IS NULL
       RETURNING id::text AS id, client_id, redirect_uri, code_challenge, user_id, tenant_id`;
    if (!row) return bad("code expired or already used");
    if (
      row.client_id !== clientId ||
      row.redirect_uri !== (body.redirect_uri ?? "") ||
      !pkceMatches(body.code_verifier ?? "", row.code_challenge)
    ) {
      await revokeRow(row.id);
      return bad("code does not match this client");
    }
    if (!(await stillAllowed(row.user_id, row.tenant_id))) {
      await revokeRow(row.id);
      return bad("no longer allowed");
    }
    return { ok: true, body: await issue(row.id, null) };
  }
  if (body.grant_type === "refresh_token") {
    const h = tokenHash(body.refresh_token ?? "");
    const row = await db.queryRow<{
      id: string;
      client_id: string;
      user_id: string;
      tenant_id: string;
    }>`
      UPDATE assistant_connections SET refresh_hash = NULL, prev_refresh_hash = ${h}
       WHERE refresh_hash = ${h} AND client_id = ${clientId} AND refresh_expires_at > now()
         AND revoked_at IS NULL
       RETURNING id::text AS id, client_id, user_id, tenant_id`;
    // Claimed in one step: of two simultaneous refreshes with one token only one wins, and the
    // loser then hits the reuse check below.
    if (!row) {
      // A rotated-out refresh token presented again: assume it leaked and end the connection.
      const reused = await db.queryRow<{ id: string }>`
        SELECT id::text AS id FROM assistant_connections WHERE prev_refresh_hash = ${h} AND revoked_at IS NULL`;
      if (reused) await revokeRow(reused.id);
      return bad("refresh token expired or revoked");
    }
    if (!(await stillAllowed(row.user_id, row.tenant_id))) {
      await revokeRow(row.id);
      return bad("no longer allowed");
    }
    return { ok: true, body: await issue(row.id, h) };
  }
  return { ok: false, error: "unsupported_grant_type", why: "authorization_code or refresh_token" };
}

export const oauthToken = api.raw(
  { expose: true, auth: false, method: "POST", path: "/identity/oauth/token", sensitive: true },
  async (req, res) => {
    if (await limited(res)) return;
    let body: Record<string, unknown>;
    try {
      body = await readBody(req);
    } catch {
      return oauthError(res, 400, "invalid_request", "form-encoded body expected");
    }
    const strings = Object.fromEntries(Object.keys(body).map((k) => [k, field(body, k)]));
    const r = await tokenGrant(strings);
    if (!r.ok) return oauthError(res, 400, r.error, r.why);
    send(res, 200, r.body);
  },
);

/** RFC 7009: revoke by access or refresh token; always 200 (no existence leak). */
export async function revokeByToken(token: string): Promise<void> {
  const h = tokenHash(token);
  const row = await db.queryRow<{ id: string }>`
    SELECT id::text AS id FROM assistant_connections
     WHERE (access_hash = ${h} OR refresh_hash = ${h}) AND revoked_at IS NULL`;
  if (row) await revokeRow(row.id);
}

export const oauthRevoke = api.raw(
  { expose: true, auth: false, method: "POST", path: "/identity/oauth/revoke", sensitive: true },
  async (req, res) => {
    if (await limited(res)) return;
    try {
      await revokeByToken(field(await readBody(req), "token"));
    } catch {
      // RFC 7009 §2.2: an invalid token is not an error.
    }
    send(res, 200, {});
  },
);

// --- the person's list -------------------------------------------------------------------------

export interface AssistantConnectionView {
  /** acx_… */
  id: string;
  clientName: string;
  scope: string;
  connectedAt: string;
  lastUsedAt: string | null;
}

export const listAssistantConnections = api(
  { expose: true, auth: true, method: "GET", path: "/identity/assistant-connections" },
  async (): Promise<{
    connections: AssistantConnectionView[];
    allowed: boolean;
    /** The address families paste into their assistant ("add a connector"). */
    mcpUrl: string;
  }> =>
    guard(async () => {
      const a = consenter();
      const rows = await db.queryAll<{
        id: string;
        client_name: string;
        scope: string;
        connected_at: Date;
        last_used_at: Date | null;
      }>`
        SELECT id::text AS id, client_name, scope, connected_at, last_used_at FROM assistant_connections
         WHERE user_id = ${fromPublicId("user", a.userID)} AND tenant_id = ${a.tenantID}
           AND connected_at IS NOT NULL AND revoked_at IS NULL
         ORDER BY connected_at DESC`;
      return {
        connections: rows.map((r) => ({
          id: toPublicId("assistantConnection", r.id),
          clientName: r.client_name,
          scope: r.scope,
          connectedAt: new Date(r.connected_at).toISOString(),
          lastUsedAt: r.last_used_at ? new Date(r.last_used_at).toISOString() : null,
        })),
        allowed: await assistantsAllowed(a.tenantID),
        mcpUrl: mcpResource(api_()),
      };
    }),
);

export const revokeAssistantConnection = api(
  { expose: true, auth: true, method: "PUT", path: "/identity/assistant-connections/:id/revoke" },
  async ({ id }: { id: string }): Promise<{ revoked: boolean }> =>
    guard(async () => {
      const a = consenter();
      const uuid = tryFromPublicId("assistantConnection", id);
      const row = uuid
        ? await db.queryRow<{ client_name: string }>`
            UPDATE assistant_connections SET revoked_at = now(), access_hash = NULL, refresh_hash = NULL,
                   code_hash = NULL
             WHERE id = ${uuid} AND user_id = ${fromPublicId("user", a.userID)}
               AND tenant_id = ${a.tenantID} AND revoked_at IS NULL
             RETURNING client_name`
        : null;
      // Already revoked (or not theirs) reads the same: nothing left to stop.
      if (!row) return { revoked: false };
      await recordAudit(a, a.tenantID, {
        action: "assistant_connection.revoked",
        scopePath: a.grantedPaths[0]?.split(".")[0] ?? "root",
        target: { type: "assistant_connection", id, label: row.client_name },
        changes: [],
      });
      return { revoked: true };
    }),
);

// --- the MCP endpoint's lookup -----------------------------------------------------------------

/** An access token → the person's AuthData in the consented academy, or null. */
export async function assistantAuthData(token: string): Promise<AuthData | null> {
  if (!token.startsWith(ACCESS_PREFIX)) return null;
  const row = await db.queryRow<{
    id: string;
    user_id: string;
    tenant_id: string;
    name: string;
    person_id: string | null;
    last_used_at: Date | null;
  }>`
    SELECT c.id::text AS id, c.user_id, c.tenant_id, u.name, u."personId" AS person_id, c.last_used_at
      FROM assistant_connections c JOIN "user" u ON u.id = c.user_id
     WHERE c.access_hash = ${tokenHash(token)} AND c.access_expires_at > now() AND c.revoked_at IS NULL`;
  if (!row || !(await assistantsAllowed(row.tenant_id))) return null;
  let a: AuthData;
  try {
    a = await authDataFor(
      {
        method: "assistant",
        userUuid: row.user_id,
        name: row.name,
        personID: row.person_id,
        sessionID: null,
        activeTenantId: row.tenant_id,
      },
      null,
    );
  } catch {
    return null;
  }
  // The membership ended: authDataFor dropped the tenant.
  if (a.tenantID !== row.tenant_id) return null;
  // One write per 5 minutes is enough for "last used".
  if (!row.last_used_at || Date.now() - new Date(row.last_used_at).getTime() > 5 * 60_000)
    await db.exec`UPDATE assistant_connections SET last_used_at = now() WHERE id = ${row.id}`;
  return a;
}

export const assistantAuth = api(
  { expose: false, method: "POST", path: "/internal/identity/assistant-auth", sensitive: true },
  async (req: { token: string }): Promise<{ authData: AuthData | null }> =>
    guard(async () => ({ authData: await assistantAuthData(req.token ?? "") })),
);
