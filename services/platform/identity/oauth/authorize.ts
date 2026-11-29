import { fromPublicId } from "@academorix/db";
import { AI_CONNECTOR_GRANT_DAYS } from "@academorix/domain";
import { appMeta, currentRequest } from "encore.dev";
import { api } from "encore.dev/api";

import type { AuditInput } from "../../../lib/audit";
import type { AuthData } from "../../../lib/auth-data";
import { caller } from "../../../lib/authz";
import { envConfig, type EnvConfig } from "../../../lib/env-config";
import { coded, guard } from "../../../lib/errors";
import { hit, type RateLimitRule } from "../../../lib/rate-limit";
import { signupAttempts } from "../cache";
import { isLocal } from "../secrets";
import { resolveClient } from "./clients";
import { oauthDiscoveryOn, oauthIssuer, oauthResources, oauthScopeCatalogue } from "./config";
import { signingReady } from "./keys";
import {
  CODE_TTL_MS,
  authorizeRequest,
  authorizeTarget,
  chosenScopes,
  clientDomain,
  connectorClientKey,
  oauthError,
  redirectBack,
  redirectMatches,
  tokenHash,
  type AuthorizeRequest,
  type OAuthClient,
} from "./rules";
import { auditGrant, academyRegionProblem, oauthDeps } from "./standing";
import { createGrant, getClient, grantsOfUser, insertCode, randomSecret } from "./store";

/*
 * The consent screen's two calls (ACA-2714). The page on the sign-in host
 * (`/oauth/authorize?…`, apps/console/src/routes/oauth-authorize.tsx) sends the authorization
 * request's query string exactly as the client built it; the server parses and checks all of it
 * each time, so nothing the page holds can widen it.
 *
 *   POST /identity/oauth/consent    what the screen shows: the client, its address, the academy
 *                                   and the scopes; or where to send the browser back with an
 *                                   error; or why it can't be allowed here ("closed")
 *   POST /identity/oauth/decision   Allow (with the scopes the person kept) or Cancel: the browser
 *                                   goes back to the client's exact redirect with a code or
 *                                   `access_denied`
 *
 * Who may decide: a person's own browser session (`session_cookie`), from the sign-in host's own
 * pages. Never a bearer token, an API key, an OAuth token, a support session or an authority
 * principal: an outside assistant can never approve itself, and no request parameter skips the
 * screen (there is no `prompt=none`; every grant is a press of Allow).
 *
 * The academy is the session's active academy (AGENTS.md rule 10): the person changes it with the
 * academy switcher on the screen (`useSwitchTenant`), never with a request parameter, and the
 * grant is bound to it alone. Allow names the academy the screen showed; when the session's academy
 * is no longer that one (switched in another tab), Allow is refused and the screen is read again
 * (ACA-2716). The scopes offered are the assistant's area scopes in force for the person in that
 * academy (`connectorConsent`, the four layers).
 */

/** Whether this environment serves the authorization server at all (tests stand in for production). */
export const authorizeDeps = {
  served: (): boolean => oauthDiscoveryOn(envConfig()),
};

/**
 * Where the server is dark (production until the switch-on gates), the screen and the decision
 * answer not_found like the machine endpoints, before the caller, the client or any fetch is looked
 * at: no metadata document is fetched and no client row is written there.
 */
function assertServed(): void {
  if (!authorizeDeps.served()) throw coded.notFound("identity_oauth_not_found", "not found");
}

/** Per person: far more than anyone pressing Allow. */
export const OAUTH_DECISION_LIMIT = {
  bucket: "oauth-decision-user",
  max: 30,
  windowMs: 60_000,
} satisfies RateLimitRule;

/** Console dev servers of a local backend. */
const LOCAL_PAGES = ["http://localhost:3200", "http://localhost:4200", "http://localhost:4201"];

/**
 * Whether the request comes from the sign-in host's own page: this environment's sign-in host or
 * console (local dev servers locally). Anything else, a missing Origin included, is refused.
 */
export function oauthOriginAllowed(
  origin: string | undefined,
  env: Pick<EnvConfig, "authUrl" | "consoleUrl">,
  local: boolean,
): boolean {
  if (!origin) return false;
  const allowed = [new URL(env.authUrl).origin, new URL(env.consoleUrl).origin];
  return allowed.includes(origin) || (local && LOCAL_PAGES.includes(origin));
}

function requestOrigin(): string | undefined {
  const req = currentRequest();
  const h = req && req.type === "api-call" ? req.headers["origin"] : undefined;
  return Array.isArray(h) ? h[0] : h;
}

/** `encore test` calls carry no headers: they stand for the sign-in host's own page. */
function originOfRequest(): string | undefined {
  return (
    requestOrigin() ??
    (appMeta().environment.type === "test" ? new URL(envConfig().authUrl).origin : undefined)
  );
}

/** Who may see the screen and decide: a person's own browser session in an academy. */
function assertDecider(a: AuthData, origin: string | undefined): AuthData & { tenantID: string } {
  if (a.actingFor)
    throw coded.permissionDenied(
      "identity_not_available_in_support_session",
      "not available in a support session",
    );
  if (a.method !== "session_cookie" || !a.sessionID)
    throw coded.permissionDenied(
      "identity_oauth_browser_only",
      "connect an app from your browser, signed in as yourself",
    );
  if (!oauthOriginAllowed(origin, envConfig(), isLocal()))
    throw coded.permissionDenied(
      "identity_not_available_from_this_page",
      "not available from this page",
    );
  const tenantID = a.tenantID;
  if (!tenantID)
    throw coded.failedPrecondition(
      "identity_oauth_no_academy",
      "choose an academy before you connect an app",
    );
  return { ...a, tenantID };
}

export interface OAuthClientView {
  id: string;
  name: string;
  /** The address the screen names: the client's own host, or null for an app on this device. */
  domain: string | null;
  /** True when the client returns only to this computer or an app's own link. */
  device: boolean;
  /** How the client is known: its own metadata document (its address is proved) or a registration. */
  kind: "metadata_document" | "dynamic";
}

export interface OAuthConsentView {
  /** consent: show the screen; redirect: send the browser to `redirectUrl`; closed: can't be allowed here. */
  outcome: "consent" | "redirect" | "closed";
  redirectUrl: string | null;
  client: OAuthClientView | null;
  /** The academy the grant would be for: the session's. */
  academy: { id: string; name: string } | null;
  /** The scopes the person may allow (asked for by the client and offered by the assistant). */
  scopes: string[];
  /** How long the grant lasts. */
  expiresInDays: number;
  /** A live grant for this app and academy exists: Allow replaces it. */
  replaces: boolean;
  /** Why it can't be allowed here: the academy's switch, or nothing to offer this person. */
  closedReason: "switch_off" | "not_offered" | null;
}

type Evaluation =
  | { kind: "redirect"; url: string }
  | {
      kind: "closed";
      reason: "switch_off" | "not_offered";
      client: OAuthClient;
      request: AuthorizeRequest;
    }
  | { kind: "ok"; client: OAuthClient; request: AuthorizeRequest; offered: string[] };

const viewOf = (c: OAuthClient): OAuthClientView => ({
  id: c.id,
  name: c.name,
  ...clientDomain(c),
  kind: c.kind,
});

/** Every check of an authorization request, for the person deciding. Page errors throw. */
async function evaluate(
  a: AuthData & { tenantID: string },
  query: string,
  now: Date,
): Promise<Evaluation> {
  const env = envConfig();
  const issuer = oauthIssuer(env);
  const target = authorizeTarget(query ?? "");
  if (!target.ok)
    throw target.page === "invalid_client"
      ? coded.invalidArgument("identity_oauth_invalid_client", "this app is not known")
      : coded.invalidArgument(
          "identity_oauth_invalid_request",
          "this connection link is not valid",
        );
  const found = await resolveClient(target.clientId, now);
  if (!found.ok)
    throw found.reason === "client_unreachable"
      ? coded.failedPrecondition(
          "identity_oauth_client_unreachable",
          "the app's details could not be read; try again later",
        )
      : coded.invalidArgument("identity_oauth_invalid_client", "this app is not known");
  const client = found.client;
  // Never redirect to an address the client did not register, byte for byte.
  if (!redirectMatches(client, target.redirectUri))
    throw coded.invalidArgument(
      "identity_oauth_redirect_mismatch",
      "this app asked to return to an address it did not register",
    );
  const checked = authorizeRequest(target, {
    catalogue: oauthScopeCatalogue(),
    resources: oauthResources(env),
  });
  if (!checked.ok)
    return {
      kind: "redirect",
      url: redirectBack(target.redirectUri, issuer, checked.state, checked.error),
    };
  const request = checked.request;
  if ((await academyRegionProblem(a.tenantID)) !== null)
    throw coded.failedPrecondition(
      "identity_oauth_region_unknown",
      "this academy's data region is not served here",
    );
  const on =
    (await oauthDeps.flagOn(a).catch(() => false)) && (await oauthDeps.aiOn(a).catch(() => false));
  if (!on) return { kind: "closed", reason: "switch_off", client, request };
  let offered: readonly string[];
  try {
    offered = await oauthDeps.offeredScopes(a, {
      key: connectorClientKey(client),
      name: client.name,
    });
  } catch {
    offered = [];
  }
  const allowed = request.scopes.filter((s) => offered.includes(s));
  if (allowed.length === 0) return { kind: "closed", reason: "not_offered", client, request };
  return { kind: "ok", client, request, offered: allowed };
}

/** The screen's data, apart from the endpoint so tests can pass the Origin. */
export async function oauthConsentFor(
  a: AuthData,
  query: string,
  origin: string | undefined,
  now = new Date(),
): Promise<OAuthConsentView> {
  assertServed();
  const d = assertDecider(a, origin);
  const e = await evaluate(d, query, now);
  const empty = {
    client: null,
    academy: null,
    scopes: [],
    expiresInDays: AI_CONNECTOR_GRANT_DAYS,
    replaces: false,
    closedReason: null,
  };
  if (e.kind === "redirect") return { ...empty, outcome: "redirect", redirectUrl: e.url };
  const name = (await oauthDeps.tenantName(d.tenantID).catch(() => null)) ?? "";
  const academy = { id: d.tenantID, name };
  if (e.kind === "closed")
    return {
      ...empty,
      outcome: "closed",
      redirectUrl: null,
      client: viewOf(e.client),
      academy,
      closedReason: e.reason,
    };
  const live = await grantsOfUser(fromPublicId("user", d.userID), now);
  return {
    outcome: "consent",
    redirectUrl: null,
    client: viewOf(e.client),
    academy,
    scopes: e.offered,
    expiresInDays: AI_CONNECTOR_GRANT_DAYS,
    replaces: live.some(
      (g) =>
        g.tenantId === d.tenantID &&
        g.clientId === e.client.id &&
        g.resource === e.request.resource,
    ),
    closedReason: null,
  };
}

export interface OAuthDecisionRequest {
  /** The authorization request's query string, exactly as the page received it. */
  query: string;
  /** Allow (true) or Cancel (false). */
  allow: boolean;
  /** The scopes the person kept (Allow only): at least one, each offered on the screen. */
  scopes?: string[];
  /**
   * The academy the screen showed (`OAuthConsentView.academy.id`; Allow only). It never chooses
   * the academy (the session does, AGENTS.md rule 10): it only confirms that the session's academy
   * is still the one the person saw, so switching academy in another tab after the screen was drawn
   * can't bind the grant to an academy they never looked at (ACA-2716: one academy per grant,
   * chosen on the consent screen).
   */
  academyId?: string;
}

/** The decision, apart from the endpoint so tests can pass the Origin. */
export async function oauthDecisionFor(
  a: AuthData,
  req: OAuthDecisionRequest,
  origin: string | undefined,
  now = new Date(),
): Promise<{ redirectUrl: string }> {
  assertServed();
  const d = assertDecider(a, origin);
  await hit(signupAttempts, OAUTH_DECISION_LIMIT, d.userID);
  const issuer = oauthIssuer(envConfig());
  const e = await evaluate(d, req.query, now);
  if (e.kind === "redirect") return { redirectUrl: e.url };
  const back = (answer: { code: string } | ReturnType<typeof oauthError>) => ({
    redirectUrl: redirectBack(e.request.redirectUri, issuer, e.request.state, answer),
  });
  if (req.allow !== true) return back(oauthError("access_denied", "the person did not allow it"));
  if (e.kind === "closed")
    throw coded.failedPrecondition(
      "identity_oauth_off",
      "connecting outside apps is not switched on for this academy",
    );
  if (req.academyId !== d.tenantID)
    throw coded.failedPrecondition(
      "identity_oauth_academy_changed",
      "the academy changed since this screen was shown; look at it again",
    );
  const chosen = chosenScopes(req.scopes ?? [], e.offered);
  if (!chosen.ok)
    throw coded.invalidArgument(
      "identity_oauth_scope_missing",
      chosen.reason === "none" ? "choose what the app may do" : "that permission was not offered",
    );
  if (!(await signingReady()))
    throw coded.failedPrecondition(
      "identity_oauth_unavailable",
      "connecting apps is not available right now",
    );
  const userUuid = fromPublicId("user", d.userID);
  const { id, replaced } = await createGrant({
    userUuid,
    tenantId: d.tenantID,
    clientId: e.client.id,
    scopes: chosen.scopes,
    resource: e.request.resource,
    expiresAt: new Date(now.getTime() + AI_CONNECTOR_GRANT_DAYS * 86_400_000),
    now,
  });
  const code = randomSecret("oacd");
  await insertCode({
    codeHash: tokenHash(code),
    grantId: id,
    clientId: e.client.id,
    redirectUri: e.request.redirectUri,
    codeChallenge: e.request.codeChallenge,
    resource: e.request.resource,
    scopes: chosen.scopes,
    expiresAt: new Date(now.getTime() + CODE_TTL_MS),
  });
  const changes: NonNullable<AuditInput["changes"]> = [
    { field: "scopes", after: chosen.scopes, class: "internal" },
    { field: "resource", after: e.request.resource, class: "internal" },
  ];
  if (replaced.length) changes.push({ field: "replaced", after: replaced, class: "internal" });
  await auditGrant(
    d,
    { id, tenantId: d.tenantID, clientId: e.client.id },
    "oauth.grant_issued",
    changes,
  );
  return back({ code });
}

export const oauthConsent = api(
  { expose: true, auth: true, method: "POST", path: "/identity/oauth/consent", sensitive: true },
  async (req: { query: string }): Promise<OAuthConsentView> =>
    guard(() => oauthConsentFor(caller(), req.query, originOfRequest())),
);

export const oauthDecision = api(
  { expose: true, auth: true, method: "POST", path: "/identity/oauth/decision", sensitive: true },
  async (req: OAuthDecisionRequest): Promise<{ redirectUrl: string }> =>
    guard(() => oauthDecisionFor(caller(), req, originOfRequest())),
);

/** A client's display facts by id (the Connected apps list); null for one no longer stored. */
export async function clientView(id: string): Promise<OAuthClientView | null> {
  const c = await getClient(id);
  return c ? viewOf(c) : null;
}
