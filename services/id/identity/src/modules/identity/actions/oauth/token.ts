import { randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";

import { envConfig } from "../../../../../../../platform/service-kit/env-config";
import { hitIp, type RateLimitRule } from "../../../../../../../platform/service-kit/rate-limit";
import { signupAttempts } from "../../../../infra/cache";
import { registerClient, unknownClient } from "./clients";
import { oauthDiscoveryOn, oauthIssuer, serverMetadata } from "./config";
import { publicJwks, signAccessToken, signingReady, verifyAccessToken } from "./keys";
import { tokenLifetimes, type OAuthRealm } from "./realm-rules";
import {
  clientAuthenticated,
  clientCredentials,
  codeExchangeProblem,
  oauthError,
  parseParams,
  refreshProblem,
  refreshScopes,
  tokenHash,
  type OAuthClient,
  type OAuthError,
} from "./rules";
import { publicUserId, auditGrant, grantStanding } from "./standing";
import {
  burnCode,
  getClient,
  getGrant,
  getToken,
  insertToken,
  randomSecret,
  revokeFamily,
  revokeToken,
  rotateRefresh,
  touchClient,
  touchGrant,
  type GrantRecord,
} from "./store";
import { canonicalResource } from "../../../../../../../academorix/assistant/src/modules/ai_consent/functions/security/deputy-rules";

/*
 * The authorization server's machine endpoints (ACA-2714), raw because OAuth speaks form bodies
 * and its own error shape (RFC 6749 §5.2), not Encore's:
 *
 *   GET  /oauth/metadata   RFC 8414 metadata (the sign-in host serves it at
 *                          /.well-known/oauth-authorization-server)
 *   GET  /oauth/jwks       the access tokens' public keys
 *   POST /oauth/register   Dynamic Client Registration (RFC 7591), JSON
 *   POST /oauth/token      authorization_code (PKCE S256) and refresh_token (rotating), form
 *   POST /oauth/revoke     RFC 7009, form
 *
 * In production they answer 404 until the switch-on (`OAUTH_DISCOVERY_ON`); every use of a grant
 * also checks `ai.oauth` for its academy (standing.ts). Each answer is computed by a plain
 * function (`tokenAnswer`, `revokeAnswer`, `registerAnswer`) that the tests call directly.
 *
 * Replays: a code used twice revokes every token its first use issued; a refresh token used twice
 * revokes its whole family (OAuth 2.1 §4.1.3, §4.3.1); both are audited (`oauth.replay_refused`).
 * Nothing here logs or audits a code, a token, a verifier or a secret.
 *
 * Lifetimes (ACA-2715): the academy's (and its organization's) session policy caps them. The
 * access token lives at most 10 minutes and never past the idle timeout or the grant's end under
 * the policy's lifetime; the refresh token at most 30 days, the idle timeout from now and the same
 * end, so an app idle past the timeout can't refresh (`tokenLifetimes`, realm-rules.ts).
 */

/** Per network. Codes and tokens are 256 random bits; this keeps guessing noise down. */
export const OAUTH_TOKEN_LIMIT = {
  bucket: "oauth-token-ip",
  max: 120,
  windowMs: 60_000,
} satisfies RateLimitRule;
/** Per network: registrations are rare; a client registers once. */
export const OAUTH_REGISTER_LIMIT = {
  bucket: "oauth-register-ip",
  max: 20,
  windowMs: 60 * 60_000,
} satisfies RateLimitRule;

const MAX_BODY = 64 * 1024;

export interface OAuthAnswer {
  status: number;
  body: unknown;
}

const err = (status: number, e: OAuthError): OAuthAnswer => ({ status, body: e });
const notFound = (): OAuthAnswer => ({ status: 404, body: { error: "not_found" } });
const unavailable = () =>
  err(503, oauthError("temporarily_unavailable", "the authorization server is not available"));

/**
 * A new access token and refresh token in one family: neither outlives the grant or the session
 * policy of its academy (`tokenLifetimes`). `ok: false` when no key can sign or nothing is left.
 */
async function issueTokens(
  grant: GrantRecord,
  client: OAuthClient,
  familyId: string,
  scopes: readonly string[],
  now: Date,
  realms: readonly OAuthRealm[],
): Promise<{ ok: true; body: Record<string, unknown>; jti: string } | { ok: false }> {
  const life = tokenLifetimes(realms, grant, now.getTime());
  if (life.accessTtlS < 1) return { ok: false };
  const jti = randomBytes(16).toString("hex");
  const issuer = oauthIssuer(envConfig());
  const signed = await signAccessToken(
    {
      iss: issuer,
      sub: publicUserId(grant.userId),
      aud: grant.resource,
      client_id: client.id,
      scope: scopes.join(" "),
      jti,
      tid: grant.tenantId,
      gid: grant.id,
    },
    now,
    life.accessTtlS,
  );
  if (!signed) return { ok: false };
  const refresh = randomSecret("oart");
  const refreshExpires = life.refreshExpiresAt;
  await insertToken({
    id: jti,
    kind: "access",
    grantId: grant.id,
    familyId,
    clientId: client.id,
    scopes,
    expiresAt: signed.expiresAt,
  });
  await insertToken({
    id: tokenHash(refresh),
    kind: "refresh",
    grantId: grant.id,
    familyId,
    clientId: client.id,
    scopes,
    expiresAt: refreshExpires,
  });
  await touchGrant(grant.id, now);
  await touchClient(client.id, now);
  return {
    ok: true,
    jti,
    body: {
      access_token: signed.token,
      token_type: "Bearer",
      expires_in: Math.max(1, Math.round((signed.expiresAt.getTime() - now.getTime()) / 1000)),
      refresh_token: refresh,
      scope: scopes.join(" "),
    },
  };
}

/** The client a token or revocation request authenticates as, or the 401 to answer. */
async function authenticatedClient(
  authorization: string | undefined,
  form: ReadonlyMap<string, string>,
): Promise<{ ok: true; client: OAuthClient } | { ok: false; answer: OAuthAnswer }> {
  const creds = clientCredentials(authorization, form);
  if (!creds.ok)
    return {
      ok: false,
      answer: err(creds.error.error === "invalid_client" ? 401 : 400, creds.error),
    };
  const client = await getClient(creds.clientId);
  if (!client || !clientAuthenticated(client, creds))
    return { ok: false, answer: err(401, unknownClient()) };
  return { ok: true, client };
}

/** `POST /oauth/token`, as a plain function of the form body and the Authorization header. */
export async function tokenAnswer(
  body: string,
  authorization: string | undefined,
  now = new Date(),
): Promise<OAuthAnswer> {
  if (!oauthDiscoveryOn(envConfig())) return notFound();
  if (!(await signingReady())) return unavailable();
  const parsed = parseParams(body);
  if (!parsed.ok)
    return err(400, oauthError("invalid_request", `${parsed.duplicate} is sent more than once`));
  const form = parsed.params;
  const auth = await authenticatedClient(authorization, form);
  if (!auth.ok) return auth.answer;
  const client = auth.client;
  const grantType = form.get("grant_type");
  const invalidGrant = (d: string) => err(400, oauthError("invalid_grant", d));

  if (grantType === "authorization_code") {
    const code = form.get("code");
    if (!code) return err(400, oauthError("invalid_request", "code is required"));
    const stored = await burnCode(tokenHash(code), now);
    if (!stored) return invalidGrant("the code is not valid");
    const problem = codeExchangeProblem(
      stored,
      {
        clientId: client.id,
        redirectUri: form.get("redirect_uri"),
        verifier: form.get("code_verifier"),
        resource: form.get("resource"),
      },
      now,
    );
    const grant = await getGrant(stored.grantId);
    if (problem === "replayed") {
      // The code was used before: whatever that use issued may be in a thief's hands.
      const revoked = await revokeFamily(stored.familyId, now);
      if (grant)
        await auditGrant(null, grant, "oauth.replay_refused", [
          { field: "kind", after: "code", class: "internal" },
          { field: "familyId", after: stored.familyId, class: "internal" },
          { field: "revokedTokens", after: revoked, class: "internal" },
        ]);
      return invalidGrant("the code was already used");
    }
    if (problem !== null) return invalidGrant("the code is not valid for this request");
    const standing = await grantStanding(grant, now);
    if (!grant || !standing.ok)
      return invalidGrant(
        `the grant can't be used (${standing.ok ? "consent_missing" : standing.refusal})`,
      );
    const issued = await issueTokens(
      grant,
      client,
      stored.familyId,
      stored.scopes,
      now,
      standing.realms,
    );
    if (!issued.ok) return unavailable();
    await auditGrant(standing.a, grant, "oauth.token_issued", [
      { field: "familyId", after: stored.familyId, class: "internal" },
      { field: "tokenId", after: issued.jti, class: "internal" },
      { field: "scopes", after: stored.scopes, class: "internal" },
    ]);
    return { status: 200, body: issued.body };
  }

  if (grantType === "refresh_token") {
    const refresh = form.get("refresh_token");
    if (!refresh) return err(400, oauthError("invalid_request", "refresh_token is required"));
    const stored = await getToken(tokenHash(refresh));
    if (!stored || stored.kind !== "refresh") return invalidGrant("the refresh token is not valid");
    const grant = await getGrant(stored.grantId);
    const replay = async () => {
      const revoked = await revokeFamily(stored.familyId, now);
      if (grant)
        await auditGrant(null, grant, "oauth.replay_refused", [
          { field: "kind", after: "refresh_token", class: "internal" },
          { field: "familyId", after: stored.familyId, class: "internal" },
          { field: "revokedTokens", after: revoked, class: "internal" },
        ]);
      return invalidGrant("the refresh token was already used");
    };
    const problem = refreshProblem(stored, client.id, now);
    if (problem === "replayed") return replay();
    if (problem !== null) return invalidGrant("the refresh token is not valid");
    if (!grant) return invalidGrant("the grant can't be used (consent_missing)");
    const resource = form.get("resource");
    if (resource && canonicalResource(resource, { loopback: true }) !== grant.resource)
      return err(400, oauthError("invalid_target", "the token is bound to another resource"));
    const scopes = refreshScopes(form.get("scope"), stored.scopes);
    if (!scopes.ok) return err(400, scopes.error);
    const standing = await grantStanding(grant, now);
    if (!standing.ok) return invalidGrant(`the grant can't be used (${standing.refusal})`);
    // Rotate: the old token is spent before the new pair exists; a racing second use is a replay.
    if (!(await rotateRefresh(stored.id, now))) return replay();
    const issued = await issueTokens(
      grant,
      client,
      stored.familyId,
      scopes.scopes,
      now,
      standing.realms,
    );
    if (!issued.ok) return unavailable();
    await auditGrant(standing.a, grant, "oauth.token_refreshed", [
      { field: "familyId", after: stored.familyId, class: "internal" },
      { field: "tokenId", after: issued.jti, class: "internal" },
    ]);
    return { status: 200, body: issued.body };
  }

  return err(
    400,
    oauthError("unsupported_grant_type", "grant_type: authorization_code or refresh_token"),
  );
}

/**
 * `POST /oauth/revoke` (RFC 7009). A refresh token revokes its family; an access token itself.
 * Answers 200 for any token, known or not, of this client or not (§2.2): only the client's own
 * tokens are touched.
 */
export async function revokeAnswer(
  body: string,
  authorization: string | undefined,
  now = new Date(),
): Promise<OAuthAnswer> {
  if (!oauthDiscoveryOn(envConfig())) return notFound();
  const parsed = parseParams(body);
  if (!parsed.ok)
    return err(400, oauthError("invalid_request", `${parsed.duplicate} is sent more than once`));
  const auth = await authenticatedClient(authorization, parsed.params);
  if (!auth.ok) return auth.answer;
  const value = parsed.params.get("token");
  if (!value) return err(400, oauthError("invalid_request", "token is required"));
  const refresh = await getToken(tokenHash(value));
  if (refresh && refresh.kind === "refresh" && refresh.clientId === auth.client.id) {
    const n = await revokeFamily(refresh.familyId, now);
    const grant = await getGrant(refresh.grantId);
    if (grant && n > 0)
      await auditGrant(null, grant, "oauth.token_revoked", [
        { field: "familyId", after: refresh.familyId, class: "internal" },
        { field: "revokedTokens", after: n, class: "internal" },
      ]);
    return { status: 200, body: {} };
  }
  const claims = await verifyAccessToken(value, oauthIssuer(envConfig()));
  if (claims && claims.client_id === auth.client.id && (await revokeToken(claims.jti, now))) {
    const grant = await getGrant(claims.gid);
    if (grant)
      await auditGrant(null, grant, "oauth.token_revoked", [
        { field: "tokenId", after: claims.jti, class: "internal" },
      ]);
  }
  return { status: 200, body: {} };
}

/** `POST /oauth/register` (RFC 7591), as a plain function of the parsed JSON body. */
export async function registerAnswer(input: unknown, now = new Date()): Promise<OAuthAnswer> {
  if (!oauthDiscoveryOn(envConfig())) return notFound();
  return registerClient(input, now);
}

/** `GET /oauth/metadata`. */
export function metadataAnswer(): OAuthAnswer {
  const env = envConfig();
  return oauthDiscoveryOn(env) ? { status: 200, body: serverMetadata(env) } : notFound();
}

/** `GET /oauth/jwks`. */
export async function jwksAnswer(): Promise<OAuthAnswer> {
  if (!oauthDiscoveryOn(envConfig())) return notFound();
  return { status: 200, body: await publicJwks() };
}

// --- the raw endpoints ----------------------------------------------------------------------------

async function readBody(req: IncomingMessage): Promise<string | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    const chunk = Buffer.isBuffer(c) ? c : Buffer.from(String(c));
    size += chunk.length;
    if (size > MAX_BODY) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function send(resp: ServerResponse, a: OAuthAnswer, cache = "no-store") {
  resp.statusCode = a.status;
  resp.setHeader("content-type", "application/json; charset=utf-8");
  resp.setHeader("cache-control", cache);
  resp.setHeader("pragma", "no-cache");
  if (a.status === 401) resp.setHeader("www-authenticate", 'Basic realm="oauth"');
  resp.end(JSON.stringify(a.body));
}

const header = (req: IncomingMessage, name: string): string | undefined => {
  const v = req.headers[name];
  return Array.isArray(v) ? v[0] : v;
};

const isForm = (req: IncomingMessage) =>
  /^application\/x-www-form-urlencoded\b/i.test(header(req, "content-type") ?? "");

/** One raw handler: rate limit, body, answer; an unexpected error is a 500 with no detail. */
function handler(
  run: (req: IncomingMessage) => Promise<OAuthAnswer>,
  cache = "no-store",
): (req: IncomingMessage, resp: ServerResponse) => Promise<void> {
  return async (req, resp) => {
    try {
      send(resp, await run(req), cache);
    } catch (e) {
      const limited = e instanceof Error && /too many attempts/i.test(e.message);
      if (!limited)
        warn("oauth endpoint failed", { error: e instanceof Error ? e.name : "unknown" });
      send(
        resp,
        limited
          ? err(429, oauthError("temporarily_unavailable", "too many requests; try again later"))
          : err(500, oauthError("server_error", "something went wrong")),
      );
    }
  };
}

export const oauthMetadata = api.raw(
  { expose: true, auth: false, method: "GET", path: "/oauth/metadata", sensitive: true },
  handler(async () => metadataAnswer(), "public, max-age=300"),
);

export const oauthJwks = api.raw(
  { expose: true, auth: false, method: "GET", path: "/oauth/jwks", sensitive: true },
  handler(() => jwksAnswer(), "public, max-age=300"),
);

export const oauthRegister = api.raw(
  { expose: true, auth: false, method: "POST", path: "/oauth/register", sensitive: true },
  handler(async (req) => {
    await hitIp(signupAttempts, OAUTH_REGISTER_LIMIT);
    if (!/^application\/json\b/i.test(header(req, "content-type") ?? ""))
      return err(
        400,
        oauthError("invalid_client_metadata", "send the metadata as application/json"),
      );
    const body = await readBody(req);
    if (body === null)
      return err(400, oauthError("invalid_client_metadata", "the body is too large"));
    let input: unknown;
    try {
      input = JSON.parse(body);
    } catch {
      return err(400, oauthError("invalid_client_metadata", "the body is not JSON"));
    }
    return registerAnswer(input);
  }),
);

export const oauthToken = api.raw(
  { expose: true, auth: false, method: "POST", path: "/oauth/token", sensitive: true },
  handler(async (req) => {
    await hitIp(signupAttempts, OAUTH_TOKEN_LIMIT);
    if (!isForm(req))
      return err(400, oauthError("invalid_request", "send application/x-www-form-urlencoded"));
    const body = await readBody(req);
    if (body === null) return err(400, oauthError("invalid_request", "the body is too large"));
    return tokenAnswer(body, header(req, "authorization"));
  }),
);

export const oauthRevoke = api.raw(
  { expose: true, auth: false, method: "POST", path: "/oauth/revoke", sensitive: true },
  handler(async (req) => {
    await hitIp(signupAttempts, OAUTH_TOKEN_LIMIT);
    if (!isForm(req))
      return err(400, oauthError("invalid_request", "send application/x-www-form-urlencoded"));
    const body = await readBody(req);
    if (body === null) return err(400, oauthError("invalid_request", "the body is too large"));
    return revokeAnswer(body, header(req, "authorization"));
  }),
);
