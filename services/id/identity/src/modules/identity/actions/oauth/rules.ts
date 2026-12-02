import { createHash, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";

import { cleanConnectorClientName } from "@academorix/domain";

import {
  canonicalResource,
  redirectUriAllowed,
  redirectUriRegistrable,
} from "../../../../../../../academorix/assistant/src/modules/ai_consent/functions/security/deputy-rules";
import { presentSecret } from "../../../../../../../platform/service-kit/secret-sentinel";

/*
 * The OAuth 2.1 authorization server's pure rules (ACA-2714; threat CD in
 * apps/academorix/docs/src/internal/security/threat-model-ai-surface.md). Nothing here reads a database, a secret or the clock
 * on its own: the endpoints (authorize.ts, token.ts, clients.ts) pass what they read, so every
 * refusal is tested without a server.
 *
 * - PKCE with S256 only: a missing challenge, `plain`, or any other method is refused (a downgrade).
 * - Redirect URIs match a registered one byte for byte (`redirectUriAllowed`, the threat register's
 *   copy, never a second one here). A wrong client or redirect is never redirected to: the page
 *   shows the error (OAuth 2.1 §4.1.2.1).
 * - Tokens are bound to one audience (RFC 8707): the resource must be one this server issues for.
 * - A parameter sent twice is refused (RFC 6749 §3.1); unknown ones are ignored, so a `tenant`
 *   parameter can never choose an academy (AGENTS.md rule 10: the academy is the session's).
 */

/** An authorization code lives this long and is used once. */
export const CODE_TTL_MS = 2 * 60_000;
/** An access token lives this long (seconds; RFC 9068 `exp - iat`). */
export const ACCESS_TOKEN_TTL_S = 10 * 60;
/** A refresh token lives this long unused; it never outlives its grant. */
export const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60_000;
/** A dynamically registered client with no grant is removed after this many days unused. */
export const UNUSED_CLIENT_PURGE_DAYS = 30;
/** A Client ID Metadata Document is fetched again after this long. */
export const CLIENT_METADATA_TTL_MS = 24 * 60 * 60_000;
/** Codes and tokens that ended are deleted this long after, revoked grants too. */
export const ENDED_PURGE_DAYS = 30;
/** At most this many redirect URIs per client. */
export const MAX_REDIRECT_URIS = 10;
/** The client's `state` is echoed back; longer is refused. */
export const MAX_STATE_LENGTH = 512;
/** A Client ID Metadata Document is at most this big (bytes). */
export const MAX_CLIENT_METADATA_BYTES = 16 * 1024;

/** RFC 7636: a S256 challenge is base64url(SHA-256(verifier)), always 43 characters. */
const CHALLENGE = /^[A-Za-z0-9_-]{43}$/;
/** RFC 7636: a verifier is 43–128 unreserved characters. */
const VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;
/** Space-separated scope tokens (RFC 6749 §3.3). */
const SCOPE_TOKEN = /^[\x21\x23-\x5B\x5D-\x7E]+$/;

/** RFC 6749 §4.1.2.1 / §5.2 error codes this server answers, plus RFC 8707's `invalid_target`. */
export type OAuthErrorCode =
  | "invalid_request"
  | "invalid_client"
  | "invalid_grant"
  | "unauthorized_client"
  | "unsupported_grant_type"
  | "unsupported_response_type"
  | "invalid_scope"
  | "access_denied"
  | "invalid_target"
  | "invalid_redirect_uri"
  | "invalid_client_metadata"
  | "server_error"
  | "temporarily_unavailable";

export interface OAuthError {
  error: OAuthErrorCode;
  error_description: string;
}

export const oauthError = (error: OAuthErrorCode, description: string): OAuthError => ({
  error,
  error_description: description,
});

const sha256 = (s: string): Buffer => createHash("sha256").update(s, "utf8").digest();

/** What is stored for a code, a refresh token or a client secret: its SHA-256, never the value. */
export const tokenHash = (value: string): string => sha256(value).toString("base64url");

/** Equality of two strings without a data-dependent early exit (both are hashed first). */
export function sameSecret(a: string, b: string): boolean {
  return timingSafeEqual(sha256(a), sha256(b));
}

/** Whether `verifier` is the S256 pre-image of `challenge`, in constant time. */
export function pkceMatches(verifier: string | undefined, challenge: string): boolean {
  if (!verifier || !VERIFIER.test(verifier) || !CHALLENGE.test(challenge)) return false;
  return sameSecret(tokenHash(verifier), challenge);
}

// --- form and query parsing ---------------------------------------------------------------------

export type ParsedParams =
  | { ok: true; params: ReadonlyMap<string, string> }
  | { ok: false; duplicate: string };

/**
 * A query string or form body as one value per name. A name sent twice is refused (RFC 6749
 * §3.1, §3.2): it is never "the first one wins", which a crafted link could use to smuggle a value.
 */
export function parseParams(text: string): ParsedParams {
  const out = new Map<string, string>();
  const body = text.startsWith("?") ? text.slice(1) : text;
  for (const [k, v] of new URLSearchParams(body)) {
    if (out.has(k)) return { ok: false, duplicate: k };
    out.set(k, v);
  }
  return { ok: true, params: out };
}

// --- clients --------------------------------------------------------------------------------------

/** How a client authenticates at the token endpoint. */
export type ClientAuthMethod = "none" | "client_secret_basic" | "client_secret_post";

export type ClientKind = "metadata_document" | "dynamic";

/** A client as the rules see it (clients.ts reads and writes it). */
export interface OAuthClient {
  id: string;
  kind: ClientKind;
  name: string;
  redirectUris: readonly string[];
  authMethod: ClientAuthMethod;
  /** SHA-256 of the client secret for a confidential dynamic client, else null. */
  secretHash: string | null;
  clientUri: string | null;
}

/** The fields kept from a registration or a metadata document (contacts and logos are dropped). */
export interface ClientMetadata {
  name: string;
  redirectUris: string[];
  authMethod: ClientAuthMethod;
  clientUri: string | null;
  softwareId: string | null;
  softwareVersion: string | null;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const stringArray = (v: unknown): string[] | null =>
  Array.isArray(v) && v.every((x) => typeof x === "string")
    ? v.filter((x) => typeof x === "string")
    : null;

const AUTH_METHODS: Readonly<Record<ClientAuthMethod, true>> = {
  none: true,
  client_secret_basic: true,
  client_secret_post: true,
};

const isAuthMethod = (v: unknown): v is ClientAuthMethod =>
  typeof v === "string" && Object.hasOwn(AUTH_METHODS, v);

function shortText(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const s = v.replace(/[\p{C}<>]/gu, "").trim();
  return s ? s.slice(0, max) : null;
}

/**
 * Validates a Dynamic Client Registration request (RFC 7591 §2) or a Client ID Metadata Document.
 * A metadata document's client is public (`none`) and its `client_id` must equal its own URL;
 * a registration may ask for a client secret. Grant types are the code and refresh only, the
 * response type `code` only. Contacts, logos and policy links are not kept (DPIA R2).
 */
export function clientMetadataFrom(
  input: unknown,
  opts: { kind: ClientKind; documentUrl?: string },
): { ok: true; metadata: ClientMetadata } | { ok: false; error: OAuthError } {
  const bad = (code: OAuthErrorCode, d: string): { ok: false; error: OAuthError } => ({
    ok: false,
    error: oauthError(code, d),
  });
  if (!isRecord(input))
    return bad("invalid_client_metadata", "the client metadata must be a JSON object");
  if (opts.kind === "metadata_document" && input.client_id !== opts.documentUrl)
    return bad("invalid_client_metadata", "client_id must equal the document's own address");
  const redirectUris = stringArray(input.redirect_uris);
  if (!redirectUris || redirectUris.length === 0 || redirectUris.length > MAX_REDIRECT_URIS)
    return bad("invalid_redirect_uri", `redirect_uris: 1 to ${MAX_REDIRECT_URIS} addresses`);
  if (!redirectUris.every(redirectUriRegistrable))
    return bad(
      "invalid_redirect_uri",
      "each redirect URI is an exact https address, a loopback http address or an app's own reverse-domain scheme (com.example.app:/…); no wildcard or fragment",
    );
  const method = input.token_endpoint_auth_method ?? "none";
  if (!isAuthMethod(method))
    return bad(
      "invalid_client_metadata",
      "token_endpoint_auth_method: none, client_secret_basic or client_secret_post",
    );
  if (opts.kind === "metadata_document" && method !== "none")
    return bad(
      "invalid_client_metadata",
      "a client identified by its metadata document is public (none)",
    );
  const grants =
    input.grant_types === undefined ? ["authorization_code"] : stringArray(input.grant_types);
  if (
    !grants ||
    !grants.includes("authorization_code") ||
    grants.some((g) => g !== "authorization_code" && g !== "refresh_token")
  )
    return bad(
      "invalid_client_metadata",
      "grant_types: authorization_code, optionally refresh_token",
    );
  const responses =
    input.response_types === undefined ? ["code"] : stringArray(input.response_types);
  if (!responses || responses.length === 0 || responses.some((r) => r !== "code"))
    return bad("invalid_client_metadata", "response_types: code");
  const clientUri = shortText(input.client_uri, 300);
  if (clientUri !== null && canonicalResource(clientUri) === null)
    return bad("invalid_client_metadata", "client_uri must be an https address");
  const fallback =
    opts.kind === "metadata_document" && opts.documentUrl
      ? new URL(opts.documentUrl).hostname
      : "Unnamed app";
  return {
    ok: true,
    metadata: {
      name: cleanConnectorClientName(input.client_name, fallback),
      redirectUris: [...new Set(redirectUris)],
      authMethod: method,
      clientUri,
      softwareId: shortText(input.software_id, 100),
      softwareVersion: shortText(input.software_version, 40),
    },
  };
}

/**
 * Whether a `client_id` is a Client ID Metadata Document address (draft-ietf-oauth-client-id-
 * metadata-document): https, a path, no query, fragment, user info, dot segments or port, and a
 * host name (never an IP literal or localhost). Anything else is a registered client's id.
 */
export function metadataDocumentUrl(clientId: string): string | null {
  if (!clientId.startsWith("https://")) return null;
  let u: URL;
  try {
    u = new URL(clientId);
  } catch {
    return null;
  }
  if (u.href !== clientId || u.search || u.hash || u.username || u.password || u.port) return null;
  if (u.pathname === "/" || /\/\.\.?(\/|$)/.test(u.pathname)) return null;
  const host = u.hostname.toLowerCase();
  if (isIP(host.replace(/^\[|\]$/g, "")) !== 0 || host === "localhost" || !host.includes("."))
    return null;
  if (host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal"))
    return null;
  return clientId;
}

function ipv4Parts(ip: string): number[] | null {
  const parts = ip.split(".").map(Number);
  return parts.length === 4 && parts.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)
    ? parts
    : null;
}

/**
 * Whether an address resolved for a metadata document is one we must never fetch from: loopback,
 * private, link-local (cloud metadata), carrier-grade NAT, multicast, reserved, unspecified, and
 * their IPv6 forms (ULA, link-local, IPv4-mapped). The DPIA's "refuses internal addresses".
 */
export function isInternalAddress(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) {
    const p = ipv4Parts(ip);
    if (!p) return true;
    const [a = 0, b = 0] = p;
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 0) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }
  if (v === 6) {
    const s = ip.toLowerCase();
    if (s === "::" || s === "::1") return true;
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(s);
    if (mapped?.[1]) return isInternalAddress(mapped[1]);
    return (
      /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(s) || s.startsWith("64:ff9b:") || s.startsWith("2001:db8")
    );
  }
  return true;
}

/**
 * What the consent screen names as the client's address: a metadata document's own host (the
 * client proved it by serving the document there), else the host of its https redirect. A client
 * that only returns to this computer or to an app's own scheme says so, never a made-up domain.
 */
export function clientDomain(client: Pick<OAuthClient, "id" | "kind" | "redirectUris">): {
  domain: string | null;
  device: boolean;
} {
  if (client.kind === "metadata_document") {
    const url = metadataDocumentUrl(client.id);
    if (url) return { domain: new URL(url).hostname.toLowerCase(), device: false };
  }
  for (const r of client.redirectUris) {
    const u = new URL(r);
    if (u.protocol === "https:") return { domain: u.hostname.toLowerCase(), device: false };
  }
  return { domain: null, device: true };
}

/** The key the assistant's consent knows a client by (`CONNECTOR_CLIENT_ID`): host or id, lower case. */
export function connectorClientKey(
  client: Pick<OAuthClient, "id" | "kind" | "redirectUris">,
): string {
  const { domain } = clientDomain(client);
  const raw = client.kind === "metadata_document" && domain ? domain : client.id.toLowerCase();
  const key = raw
    .replace(/[^a-z0-9._-]/g, "-")
    .replace(/^[^a-z0-9]+/, "")
    .slice(0, 64);
  return key.length >= 2 ? key : `client-${key}`;
}

// --- scopes ----------------------------------------------------------------------------------------

/**
 * Words no scope may ever carry (the safety lines and ACA-2716: paying, refunds, permissions,
 * exports, mass messages, deletes, and the special-category areas). A catalogue that names one is a
 * build error (`scopeCatalogueProblem`), and a request naming one is `invalid_scope`.
 */
export const NEVER_SCOPE_WORDS: readonly string[] = [
  "pay",
  "refund",
  "permission",
  "export",
  "delete",
  "mass",
  // message, messages, messaging
  "messag",
  "medical",
  "safeguard",
  "pickup",
  "document",
  "signature",
  "payroll",
  "bank",
  "consent",
  "secret",
  "admin",
  // the never-tool services' own areas (security/safety-lines.ts NEVER_TOOL_SERVICES)
  "safety",
  "marketing",
  "audit",
  "identity",
  "support",
  // platform/ocr (ACA-2721 D8): what was read from a passport, an ID card, a visa or a certificate
  "ocr",
];

const neverScope = (s: string): boolean => {
  const low = s.toLowerCase();
  return NEVER_SCOPE_WORDS.some((w) => low.includes(w));
};

/** Null when every scope of the catalogue is allowed to exist at all. */
export function scopeCatalogueProblem(catalogue: readonly string[]): string | null {
  const bad = catalogue.filter((s) => neverScope(s) || !SCOPE_TOKEN.test(s));
  return bad.length ? `never a scope: ${bad.join(", ")}` : null;
}

/**
 * The scopes a request asks for. Absent or empty = everything the catalogue offers, for the person
 * to narrow on the consent screen. Unknown, repeated or forbidden = `invalid_scope`.
 */
export function requestedScopes(
  raw: string | undefined,
  catalogue: readonly string[],
): { ok: true; scopes: string[] } | { ok: false; error: OAuthError } {
  const words = (raw ?? "").split(" ").filter((w) => w !== "");
  if (words.length === 0) return { ok: true, scopes: [...catalogue] };
  if (new Set(words).size !== words.length)
    return { ok: false, error: oauthError("invalid_scope", "a scope is listed twice") };
  const unknown = words.filter((w) => neverScope(w) || !catalogue.includes(w));
  if (unknown.length)
    return { ok: false, error: oauthError("invalid_scope", `unknown scope: ${unknown.join(" ")}`) };
  return { ok: true, scopes: words };
}

/**
 * What the person's choice on the consent screen may be: at least one, each among the scopes
 * the request asked for and the assistant offers this person, no repeats.
 */
export function chosenScopes(
  chosen: readonly string[],
  allowed: readonly string[],
): { ok: true; scopes: string[] } | { ok: false; reason: "none" | "not_offered" } {
  if (chosen.length === 0) return { ok: false, reason: "none" };
  if (new Set(chosen).size !== chosen.length || chosen.some((s) => !allowed.includes(s)))
    return { ok: false, reason: "not_offered" };
  return { ok: true, scopes: [...chosen] };
}

/** The scopes a refresh may ask for: a subset of the grant's, never more (RFC 6749 §6). */
export function refreshScopes(
  raw: string | undefined,
  granted: readonly string[],
): { ok: true; scopes: string[] } | { ok: false; error: OAuthError } {
  const words = (raw ?? "").split(" ").filter((w) => w !== "");
  if (words.length === 0) return { ok: true, scopes: [...granted] };
  if (words.some((w) => !granted.includes(w)))
    return { ok: false, error: oauthError("invalid_scope", "a refresh can't add a scope") };
  return { ok: true, scopes: [...new Set(words)] };
}

// --- the authorization request -------------------------------------------------------------------

/** A request the page may show (after the client and its redirect were checked). */
export interface AuthorizeRequest {
  clientId: string;
  redirectUri: string;
  state: string | null;
  codeChallenge: string;
  scopes: string[];
  resource: string;
}

/**
 * Stage 1 of an authorization request: who asks and where to answer. These failures are shown on
 * the page and never redirected (a wrong client or redirect could send a code to an attacker).
 */
export type AuthorizeTarget =
  | { ok: true; params: ReadonlyMap<string, string>; clientId: string; redirectUri: string }
  | { ok: false; page: "invalid_request" | "invalid_client" };

export function authorizeTarget(query: string): AuthorizeTarget {
  const parsed = parseParams(query);
  if (!parsed.ok) return { ok: false, page: "invalid_request" };
  const clientId = parsed.params.get("client_id") ?? "";
  const redirectUri = parsed.params.get("redirect_uri") ?? "";
  if (!clientId || clientId.length > 512) return { ok: false, page: "invalid_client" };
  if (!redirectUri || redirectUri.length > 2048) return { ok: false, page: "invalid_request" };
  return { ok: true, params: parsed.params, clientId, redirectUri };
}

/** Whether the request's redirect is one of the client's, byte for byte. */
export const redirectMatches = (client: Pick<OAuthClient, "redirectUris">, presented: string) =>
  redirectUriAllowed(client.redirectUris, presented);

/**
 * Stage 2: the rest of the request, checked once the client and its redirect are known. These
 * failures go back to the client's redirect with `error` (RFC 6749 §4.1.2.1).
 *
 * PKCE downgrade: no challenge, `plain`, a missing method or any other method is refused. The
 * resource defaults to the server's primary audience when the client names none; one it does not
 * issue for is `invalid_target` (RFC 8707 §2).
 */
export function authorizeRequest(
  target: Extract<AuthorizeTarget, { ok: true }>,
  opts: { catalogue: readonly string[]; resources: readonly string[] },
):
  | { ok: true; request: AuthorizeRequest }
  | { ok: false; error: OAuthError; state: string | null } {
  const p = target.params;
  const rawState = p.get("state");
  const state = rawState === undefined || rawState === "" ? null : rawState;
  const fail = (
    code: OAuthErrorCode,
    d: string,
  ): { ok: false; error: OAuthError; state: string | null } => ({
    ok: false,
    error: oauthError(code, d),
    state: state && state.length <= MAX_STATE_LENGTH ? state : null,
  });
  if (state !== null && state.length > MAX_STATE_LENGTH)
    return fail("invalid_request", `state is at most ${MAX_STATE_LENGTH} characters`);
  if (p.get("response_type") !== "code")
    return fail("unsupported_response_type", "response_type must be code");
  const challenge = p.get("code_challenge");
  if (!challenge) return fail("invalid_request", "code_challenge is required (PKCE)");
  if (p.get("code_challenge_method") !== "S256")
    return fail("invalid_request", "code_challenge_method must be S256");
  if (!CHALLENGE.test(challenge))
    return fail("invalid_request", "code_challenge must be a S256 challenge");
  const scopes = requestedScopes(p.get("scope"), opts.catalogue);
  if (!scopes.ok) return { ok: false, error: scopes.error, state };
  const resource = resourceFor(p.get("resource"), opts.resources);
  if (!resource) return fail("invalid_target", "this server issues no token for that resource");
  return {
    ok: true,
    request: {
      clientId: target.clientId,
      redirectUri: target.redirectUri,
      state,
      codeChallenge: challenge,
      scopes: scopes.scopes,
      resource,
    },
  };
}

/** The canonical resource a request names, or the primary one when it names none; null = refused. */
export function resourceFor(raw: string | undefined, resources: readonly string[]): string | null {
  const allowed = resources.flatMap((r) => {
    const c = canonicalResource(r, { loopback: true });
    return c ? [c] : [];
  });
  if (raw === undefined || raw === "") return allowed[0] ?? null;
  const want = canonicalResource(raw, { loopback: true });
  return want && allowed.includes(want) ? want : null;
}

/**
 * Where the browser goes back to: the client's exact redirect with the code (or the error), the
 * state unchanged and `iss` (RFC 9207), so a client talking to two servers can't be mixed up.
 */
export function redirectBack(
  redirectUri: string,
  issuer: string,
  state: string | null,
  answer: { code: string } | OAuthError,
): string {
  const u = new URL(redirectUri);
  if ("code" in answer) u.searchParams.set("code", answer.code);
  else {
    u.searchParams.set("error", answer.error);
    u.searchParams.set("error_description", answer.error_description);
  }
  if (state !== null) u.searchParams.set("state", state);
  u.searchParams.set("iss", issuer);
  return u.toString();
}

// --- the token endpoint ------------------------------------------------------------------------

/** The client's credentials as the token or revocation request carries them. */
export type ClientCredentials =
  | { ok: true; clientId: string; secret: string | null; via: ClientAuthMethod }
  | { ok: false; error: OAuthError };

/**
 * Reads the client from an `Authorization: Basic` header (RFC 6749 §2.3.1: both parts form-
 * encoded) or from the form. Two ways at once, or a Basic header the form contradicts, is refused.
 */
export function clientCredentials(
  authorization: string | undefined,
  form: ReadonlyMap<string, string>,
): ClientCredentials {
  const formId = form.get("client_id");
  const formSecret = form.get("client_secret");
  if (authorization && /^basic\s/i.test(authorization)) {
    if (formSecret !== undefined)
      return {
        ok: false,
        error: oauthError("invalid_request", "use one client authentication method"),
      };
    let decoded: string;
    try {
      decoded = Buffer.from(authorization.replace(/^basic\s+/i, ""), "base64").toString("utf8");
    } catch {
      return { ok: false, error: oauthError("invalid_client", "client authentication failed") };
    }
    const i = decoded.indexOf(":");
    if (i < 1)
      return { ok: false, error: oauthError("invalid_client", "client authentication failed") };
    let id: string;
    let secret: string;
    try {
      id = decodeURIComponent(decoded.slice(0, i).replace(/\+/g, " "));
      secret = decodeURIComponent(decoded.slice(i + 1).replace(/\+/g, " "));
    } catch {
      return { ok: false, error: oauthError("invalid_client", "client authentication failed") };
    }
    if (formId !== undefined && formId !== id)
      return {
        ok: false,
        error: oauthError("invalid_request", "client_id differs from the authentication"),
      };
    return { ok: true, clientId: id, secret, via: "client_secret_basic" };
  }
  if (!formId) return { ok: false, error: oauthError("invalid_client", "client_id is required") };
  if (formSecret !== undefined)
    return { ok: true, clientId: formId, secret: formSecret, via: "client_secret_post" };
  return { ok: true, clientId: formId, secret: null, via: "none" };
}

/** Whether the presented credentials authenticate this client, as it registered. */
export function clientAuthenticated(
  client: Pick<OAuthClient, "authMethod" | "secretHash">,
  creds: Extract<ClientCredentials, { ok: true }>,
): boolean {
  if (client.authMethod === "none") return creds.via === "none";
  if (creds.via !== client.authMethod || creds.secret === null || client.secretHash === null)
    return false;
  return sameSecret(tokenHash(creds.secret), client.secretHash);
}

/** A code exchange as the stored code sees it. */
export interface StoredCode {
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  resource: string;
  expiresAt: Date;
  usedAt: Date | null;
}

/**
 * Why a code exchange is refused, or null. Every refusal is `invalid_grant` (RFC 6749 §5.2): a
 * used code (replay: the caller also revokes what it issued), another client's code, a redirect
 * that differs from the authorization request's, a verifier that doesn't match (PKCE), a resource
 * other than the one consented to.
 */
export function codeExchangeProblem(
  code: StoredCode,
  req: {
    clientId: string;
    redirectUri: string | undefined;
    verifier: string | undefined;
    resource: string | undefined;
  },
  now: Date,
):
  | "replayed"
  | "expired"
  | "wrong_client"
  | "redirect_mismatch"
  | "pkce_failed"
  | "wrong_resource"
  | null {
  if (code.usedAt !== null) return "replayed";
  if (code.expiresAt.getTime() <= now.getTime()) return "expired";
  if (code.clientId !== req.clientId) return "wrong_client";
  if (req.redirectUri !== undefined && req.redirectUri !== code.redirectUri)
    return "redirect_mismatch";
  if (!pkceMatches(req.verifier, code.codeChallenge)) return "pkce_failed";
  if (req.resource !== undefined && req.resource !== "") {
    const want = canonicalResource(req.resource, { loopback: true });
    if (want !== code.resource) return "wrong_resource";
  }
  return null;
}

/** A refresh token as stored. */
export interface StoredRefresh {
  clientId: string;
  expiresAt: Date;
  usedAt: Date | null;
  revokedAt: Date | null;
}

/**
 * Why a refresh is refused, or null. A refresh token already rotated is a replay: the caller
 * revokes the whole family (every refresh and access token born from the same code), because
 * either the client or a thief holds a stolen copy (OAuth 2.1 §4.3.1, refresh token rotation).
 */
export function refreshProblem(
  token: StoredRefresh,
  clientId: string,
  now: Date,
): "replayed" | "revoked" | "expired" | "wrong_client" | null {
  if (token.clientId !== clientId) return "wrong_client";
  if (token.revokedAt !== null) return "revoked";
  if (token.usedAt !== null) return "replayed";
  if (token.expiresAt.getTime() <= now.getTime()) return "expired";
  return null;
}

// --- grants and their standing ------------------------------------------------------------------

/** Why a grant can't be used right now (consent, token, refresh, introspection), or null. */
export type GrantRefusal =
  | "consent_missing"
  | "grant_revoked"
  | "grant_expired"
  | "switch_off"
  | "not_member"
  | "region_unknown"
  | "scope_missing"
  | "wrong_academy"
  // The academy's (and its organization's) sign-in policy on the grant (ACA-2715, realm-rules.ts).
  | "session_ended"
  | "session_idle"
  | "sign_in_method"
  | "factor_required"
  | "policy_unavailable";

/** A grant as stored. */
export interface StoredGrant {
  id: string;
  userId: string;
  tenantId: string;
  clientId: string;
  scopes: readonly string[];
  resource: string;
  expiresAt: Date;
  revokedAt: Date | null;
}

/** The live checks every use of a grant makes, from facts the caller read. */
export function grantRefusal(
  grant: StoredGrant | null,
  facts: {
    now: Date;
    /** The tenant the member's AuthData resolved to for the grant's academy (null: not a member). */
    memberTenant: string | null;
    flagOn: boolean;
    regionProblem: "unknown" | "not_served" | null;
    /** A scope the use needs, if any. */
    needsScope?: string;
  },
): GrantRefusal | null {
  if (!grant) return "consent_missing";
  if (grant.revokedAt !== null) return "grant_revoked";
  if (grant.expiresAt.getTime() <= facts.now.getTime()) return "grant_expired";
  if (facts.memberTenant === null) return "not_member";
  if (facts.memberTenant !== grant.tenantId) return "wrong_academy";
  if (!facts.flagOn) return "switch_off";
  if (facts.regionProblem !== null) return "region_unknown";
  if (facts.needsScope !== undefined && !grant.scopes.includes(facts.needsScope))
    return "scope_missing";
  return null;
}

// --- who may decide on the consent screen -------------------------------------------------------

/** What identity knows about the caller asking to see the consent screen or to decide on it. */
export interface DeciderFacts {
  /** How the credential arrived (`AuthData.method`). */
  method: string;
  /** The session the credential belongs to; null for an OAuth token's, an API key's or a workflow's AuthData. */
  sessionID: string | null;
  /**
   * `session.client` of that session row, read by identity (never from the request): `mobile` is
   * the phone app's own sign-in (set from the app's user agent when the session was created),
   * `desktop` the desktop app's; null for a browser's.
   */
  sessionClient: string | null;
  /** The request's Origin is the sign-in host's or the console's own page (`oauthOriginAllowed`). */
  originAllowed: boolean;
  /** The request carried an Origin at all (a native app sends none; a web page always does). */
  originPresent: boolean;
  /** A support session (`AuthData.actingFor`). */
  supportSession: boolean;
  /** Set only on AuthData issued for an AI workflow (member-auth): never a person pressing. */
  purpose: string | null;
}

export type DeciderVerdict =
  | { ok: true; via: "browser" | "phone_app" }
  | { ok: false; refusal: "support_session" | "browser_only" | "origin" };

/**
 * Who may see the consent screen and press Allow (threat SA: an outside assistant can never approve
 * itself). Two ways, both a person's own session in a first-party surface:
 *
 *   browser    a browser session cookie, from the sign-in host's or the console's own page (the
 *              Origin stops another site's page from deciding)
 *   phone_app  the Academorix phone app's own session (a bearer whose session row identity marked
 *              `mobile` at sign-in), from its "Connect an outside assistant" sheet (ACA-2726); a
 *              native app sends no Origin, so a request that carries another site's is refused
 *
 * Everything else is refused: a support session; an OAuth access token's AuthData, an API key's or
 * a workflow's (no session, or a purpose); a JWT; the desktop app's session or any other bearer.
 */
export function consentDecider(f: DeciderFacts): DeciderVerdict {
  if (f.supportSession) return { ok: false, refusal: "support_session" };
  if (!f.sessionID || f.purpose) return { ok: false, refusal: "browser_only" };
  if (f.method === "session_cookie")
    return f.originAllowed ? { ok: true, via: "browser" } : { ok: false, refusal: "origin" };
  if (f.method === "bearer" && f.sessionClient === "mobile")
    return !f.originPresent || f.originAllowed
      ? { ok: true, via: "phone_app" }
      : { ok: false, refusal: "origin" };
  return { ok: false, refusal: "browser_only" };
}

/** The registry facts a region check needs (`@academorix/domain` DataRegion). */
export interface RegionFacts {
  id: string;
  status: string;
}

/**
 * Whether an academy's data region is one this cell serves: an id the registry doesn't hold is
 * `unknown`, one that isn't live here `not_served` (ADR 0046). A grant never works for either.
 */
export function regionProblem(
  region: string | null | undefined,
  cell: RegionFacts,
  lookup: (id: string) => RegionFacts | undefined,
): "unknown" | "not_served" | null {
  if (!region) return "unknown";
  const r = lookup(region);
  if (!r) return "unknown";
  if (r.status !== "live" || r.id !== cell.id) return "not_served";
  return null;
}

// --- access token claims ----------------------------------------------------------------------

/** The claims an access token carries (RFC 9068), ids only. */
export interface AccessTokenClaims {
  iss: string;
  sub: string;
  aud: string;
  client_id: string;
  scope: string;
  jti: string;
  iat: number;
  exp: number;
  /** The academy (`ten_…`): the token works only there. */
  tid: string;
  /** The grant (`oag_…`). */
  gid: string;
}

/** Reads verified JWT claims into the token's shape, or null when any claim is missing or wrong. */
export function accessTokenClaims(payload: unknown): AccessTokenClaims | null {
  if (!isRecord(payload)) return null;
  const s = (k: string) => (typeof payload[k] === "string" ? String(payload[k]) : null);
  const n = (k: string) => (typeof payload[k] === "number" ? Number(payload[k]) : null);
  const iss = s("iss");
  const sub = s("sub");
  const aud = s("aud");
  const clientId = s("client_id");
  const scope = s("scope");
  const jti = s("jti");
  const tid = s("tid");
  const gid = s("gid");
  const iat = n("iat");
  const exp = n("exp");
  if (
    !iss ||
    !sub ||
    !aud ||
    !clientId ||
    scope === null ||
    !jti ||
    !tid ||
    !gid ||
    iat === null ||
    exp === null
  )
    return null;
  return { iss, sub, aud, client_id: clientId, scope, jti, iat, exp, tid, gid };
}

// --- signing keys ----------------------------------------------------------------------------------

/** A private Ed25519 JWK as the owner stores it. */
export interface Ed25519PrivateJwk {
  kty: "OKP";
  crv: "Ed25519";
  d: string;
  x: string;
  kid?: string;
}

function isEd25519PrivateJwk(v: unknown): v is Ed25519PrivateJwk {
  if (typeof v !== "object" || v === null) return false;
  const kty: unknown = Reflect.get(v, "kty");
  const crv: unknown = Reflect.get(v, "crv");
  const d: unknown = Reflect.get(v, "d");
  const x: unknown = Reflect.get(v, "x");
  const kid: unknown = Reflect.get(v, "kid");
  return (
    kty === "OKP" &&
    crv === "Ed25519" &&
    typeof d === "string" &&
    d.length > 0 &&
    typeof x === "string" &&
    x.length > 0 &&
    (kid === undefined || typeof kid === "string")
  );
}

/**
 * Parses one stored key, or null when unset (empty or the reserved "unset", ACA-2736) or malformed
 * (never throws, never logs the value).
 */
export function parseSigningJwk(raw: string | null | undefined): Ed25519PrivateJwk | null {
  const present = presentSecret(raw);
  if (!present) return null;
  try {
    const v: unknown = JSON.parse(present);
    return isEd25519PrivateJwk(v) ? v : null;
  } catch {
    return null;
  }
}

/**
 * Which signing keys the server has (ACA-2714, ACA-2736), from `OAuthSigningKey` and
 * `OAuthSigningKeyPrevious` as read (raw) and whether this is a local run or a test:
 * - `configured`: the current key, and the previous one when it is set and well formed;
 * - `local`: no current key in a local run or a test, a key of the process is made;
 * - `unavailable`: no current key anywhere else, so the server answers "temporarily unavailable"
 *   and issues nothing (fail closed).
 * A key reading the reserved "unset" is no key: a current "unset" fails closed outside local runs,
 * and a previous "unset" means there is no previous key. Never holds or returns a raw value.
 */
export type SigningKeyPlan =
  | { kind: "configured"; current: Ed25519PrivateJwk; previous: Ed25519PrivateJwk | null }
  | { kind: "local" }
  | { kind: "unavailable" };

/** The signing key plan for these two values as read (see `SigningKeyPlan`). */
export function signingKeyPlan(read: {
  current: string | null | undefined;
  previous: string | null | undefined;
  local: boolean;
}): SigningKeyPlan {
  const current = parseSigningJwk(read.current);
  if (current) return { kind: "configured", current, previous: parseSigningJwk(read.previous) };
  return read.local ? { kind: "local" } : { kind: "unavailable" };
}
