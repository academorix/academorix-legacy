import { fromPublicId } from "@academorix/db";
import { AI_CONNECTOR_GRANT_DAYS } from "@academorix/domain";
import { appMeta, currentRequest } from "encore.dev";
import { api } from "encore.dev/api";

import type { AuditInput } from "../../../../../../../platform/service-kit/audit";
import type { AuthData } from "../../../../../../../platform/service-kit/auth-data";
import { caller } from "../../../../../../../platform/service-kit/authz";
import { envConfig, type EnvConfig } from "../../../../../../../platform/service-kit/env-config";
import { coded, guard } from "../../../../../../../platform/service-kit/errors";
import { hit, type RateLimitRule } from "../../../../../../../platform/service-kit/rate-limit";
import { signupAttempts } from "../../../../infra/cache";
import { db } from "../../../../database/database";
import { isLocal } from "../../services/secrets.service";
import { clientOrigins } from "./client-origins";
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
  consentDecider,
  oauthError,
  redirectBack,
  redirectMatches,
  tokenHash,
  type AuthorizeRequest,
  type OAuthClient,
} from "./rules";
import {
  consentRealmVerdict,
  consentStepUp,
  factorProvedAt,
  grantExpiry,
  isWriteScope,
  type ConsentRealmVerdict,
  type OAuthRealm,
  type OAuthSessionFacts,
} from "./realm-rules";
import { emailOf, governingRealms, sessionFactsOf, ssoStartUrl } from "./realms";
import { auditGrant, academyRegionProblem, oauthDeps } from "./standing";
import { createGrant, getClient, grantsOfUser, insertCode, randomSecret } from "./store";
import { sessionIdOf } from "../session-ref";

/*
 * The consent screen's two calls (ACA-2714). The page on the sign-in host
 * (`/oauth/authorize?…`, apps/academorix/console/src/routes/oauth-authorize.tsx) sends the authorization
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
 * Who may decide (`consentDecider` in rules.ts): a person's own browser session (`session_cookie`),
 * from the sign-in host's own pages; or the Academorix phone app's own session (a bearer whose
 * session row identity marked `mobile` at sign-in), from the app's "Connect an outside assistant"
 * sheet (ACA-2726, apps/academorix/mobile/src/app/ai/connect.tsx), which a universal link to `/oauth/authorize`
 * opens with the same query string. Never any other bearer token, an API key, an OAuth token, a
 * workflow's AuthData, a support session or an authority principal: an outside assistant can never
 * approve itself, and no request parameter skips the screen (there is no `prompt=none`; every grant
 * is a press of Allow).
 *
 * The academy is the session's active academy (AGENTS.md rule 10): the person changes it with the
 * academy switcher on the screen (`useSwitchTenant`), never with a request parameter, and the
 * grant is bound to it alone. Allow names the academy the screen showed; when the session's academy
 * is no longer that one (switched in another tab), Allow is refused and the screen is read again
 * (ACA-2716). The scopes offered are the assistant's area scopes in force for the person in that
 * academy (`connectorConsent`, the four layers).
 *
 * SSO-aware and stepped up (ACA-2715, realm-rules.ts): the academy's (and its organization's)
 * sign-in policy judges the consenting session the way its own hosts do. Where it sends the person
 * through its identity provider, or the session is too old or made a way it doesn't take, the
 * screen answers `sign_in` (with the provider to go through) and Allow is refused
 * (`identity_oauth_sign_in_required`). A grant with a write scope, or any grant where the realm
 * requires a second factor, needs a factor proved in the realm's step-up window
 * (`identity_oauth_step_up_required`; the page asks "Confirm it's you" and presses Allow again).
 * The grant ends at the realm's session lifetime and records how the session was made and the
 * factor it relied on, so every later use is judged again (standing.ts).
 */

/** Whether this environment serves the authorization server at all (tests stand in for production). */
export const authorizeDeps = {
  served: (): boolean => oauthDiscoveryOn(envConfig()),
  /** `session.client` of a live session row (`mobile` for the phone app's own sign-in), or null. */
  sessionClient: async (sessionID: string): Promise<string | null> => {
    const row = await db.queryRow<{ client: string | null }>`
      SELECT "client" FROM "session" WHERE id = ${sessionID} AND "expiresAt" > now()`;
    return row?.client ?? null;
  },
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

/**
 * Who may see the screen and decide (`consentDecider`): a person's own browser session from the
 * sign-in host's page, or the phone app's own session, in an academy.
 */
async function assertDecider(
  a: AuthData,
  origin: string | undefined,
): Promise<AuthData & { tenantID: string }> {
  const sessionID = sessionIdOf(a);
  const verdict = consentDecider({
    method: a.method,
    sessionID,
    // Only a bearer's session row is read: a cookie is decided by its Origin, never by the row.
    sessionClient:
      a.method === "bearer" && sessionID && !a.actingFor && !a.purpose
        ? await authorizeDeps.sessionClient(sessionID).catch(() => null)
        : null,
    originAllowed: oauthOriginAllowed(origin, envConfig(), isLocal()),
    originPresent: origin !== undefined,
    supportSession: !!a.actingFor,
    purpose: a.purpose ?? null,
  });
  if (!verdict.ok) {
    if (verdict.refusal === "support_session")
      throw coded.permissionDenied(
        "identity_not_available_in_support_session",
        "not available in a support session",
      );
    if (verdict.refusal === "origin")
      throw coded.permissionDenied(
        "identity_not_available_from_this_page",
        "not available from this page",
      );
    throw coded.permissionDenied(
      "identity_oauth_browser_only",
      "connect an app from your browser or the Academorix app, signed in as yourself",
    );
  }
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

/** Why the person must sign in again before the screen, and through which provider. */
export interface OAuthSignInView {
  /**
   * sso            the academy or organization signs its people in through its identity provider
   * method         this way of signing in isn't accepted for this academy: sign in another way
   * session_ended  the session is older than the academy allows, or was idle too long
   */
  reason: "sso" | "method" | "session_ended";
  /** The provider to go through (`startUrl` begins the sign-in there), or null. */
  sso: { label: string; protocol: string; startUrl: string } | null;
}

/** Whether Allow needs "Confirm it's you" first, and how. */
export interface OAuthStepUpView {
  /** never: no confirmation; writes: when a write scope is kept; always: for any grant. */
  needed: "never" | "writes" | "always";
  /** Only an authenticator app, a backup code or a passkey counts (the realm requires a factor). */
  strong: boolean;
  /** How long a confirmation stands for this academy, in minutes. */
  minutes: number;
}

export interface OAuthConsentView {
  /**
   * consent: show the screen; redirect: send the browser to `redirectUrl`; closed: can't be allowed
   * here; sign_in: sign in again first (`signIn` says why and through which provider).
   */
  outcome: "consent" | "redirect" | "closed" | "sign_in";
  redirectUrl: string | null;
  client: OAuthClientView | null;
  /** The academy the grant would be for: the session's. */
  academy: { id: string; name: string } | null;
  /** The scopes the person may allow (asked for by the client and offered by the assistant). */
  scopes: string[];
  /** How long the grant lasts, in days (rounded up). */
  expiresInDays: number;
  /** How long the grant lasts, in hours (rounded up): the academy's session lifetime may cut it. */
  expiresInHours: number;
  /** A live grant for this app and academy exists: Allow replaces it. */
  replaces: boolean;
  /** Why it can't be allowed here: the academy's switch, or nothing to offer this person. */
  closedReason: "switch_off" | "not_offered" | null;
  /** The offered scopes that let the app act (a confirmation may be needed when one is kept). */
  writeScopes: string[];
  /** Sign in again first (outcome `sign_in`), or null. */
  signIn: OAuthSignInView | null;
  /** "Confirm it's you" before Allow (outcome `consent`), or null. */
  stepUp: OAuthStepUpView | null;
}

type Evaluation =
  | { kind: "redirect"; url: string }
  | {
      kind: "closed";
      reason: "switch_off" | "not_offered";
      client: OAuthClient;
      request: AuthorizeRequest;
    }
  | {
      kind: "sign_in";
      client: OAuthClient;
      request: AuthorizeRequest;
      signIn: OAuthSignInView;
    }
  | {
      kind: "ok";
      client: OAuthClient;
      request: AuthorizeRequest;
      offered: string[];
      realms: OAuthRealm[];
      session: OAuthSessionFacts;
      verdict: Extract<ConsentRealmVerdict, { ok: true }>;
    };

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
  // ACA-2895: an app on the operator's block list (its registered id, or a new registration from
  // one of the same origins) is offered nothing; a list that can't be read offers nothing either.
  const blocked = await oauthDeps
    .clientBlocked(a, { clientId: client.id, origins: clientOrigins(client) })
    .catch(() => true);
  if (blocked) return { kind: "closed", reason: "not_offered", client, request };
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
  // The academy's (and its organization's) sign-in policy on this session (ACA-2715).
  const userUuid = fromPublicId("user", a.userID);
  let realms: OAuthRealm[];
  let session: OAuthSessionFacts | null;
  let email: string | null;
  try {
    email = await emailOf(userUuid);
    [realms, session] = await Promise.all([
      governingRealms({ uuid: userUuid, publicId: a.userID, email }, a.tenantID),
      sessionFactsOf(sessionIdOf(a) ?? "", userUuid),
    ]);
  } catch {
    throw coded.failedPrecondition(
      "identity_oauth_policy_unavailable",
      "the academy's sign-in rules could not be read; try again in a moment",
    );
  }
  if (!session)
    throw coded.unauthenticated("identity_session_ended", "the session ended; sign in again");
  const verdict = consentRealmVerdict(realms, session, email, now.getTime());
  if (!verdict.ok) {
    const conn = verdict.reason === "sso" ? verdict.realm.connection : null;
    return {
      kind: "sign_in",
      client,
      request,
      signIn: {
        reason: verdict.reason,
        sso: conn
          ? { label: conn.label, protocol: conn.protocol, startUrl: ssoStartUrl(conn) }
          : null,
      },
    };
  }
  return { kind: "ok", client, request, offered: allowed, realms, session, verdict };
}

const DAY_MS = 86_400_000;

/** What "Confirm it's you" the screen announces for the scopes offered (each Allow checks again). */
function stepUpView(e: Extract<Evaluation, { kind: "ok" }>, now: Date): OAuthStepUpView {
  const rule = { minutes: e.verdict.stepUpMinutes, strong: e.verdict.strong };
  const always = consentStepUp([], e.verdict, e.session, now.getTime());
  const writes = consentStepUp(e.offered, e.verdict, e.session, now.getTime());
  return { needed: always ? "always" : writes ? "writes" : "never", ...rule };
}

/** The screen's data, apart from the endpoint so tests can pass the Origin. */
export async function oauthConsentFor(
  a: AuthData,
  query: string,
  origin: string | undefined,
  now = new Date(),
): Promise<OAuthConsentView> {
  assertServed();
  const d = await assertDecider(a, origin);
  const e = await evaluate(d, query, now);
  const empty = {
    client: null,
    academy: null,
    scopes: [],
    expiresInDays: AI_CONNECTOR_GRANT_DAYS,
    expiresInHours: AI_CONNECTOR_GRANT_DAYS * 24,
    replaces: false,
    closedReason: null,
    writeScopes: [],
    signIn: null,
    stepUp: null,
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
  if (e.kind === "sign_in")
    return {
      ...empty,
      outcome: "sign_in",
      redirectUrl: null,
      client: viewOf(e.client),
      academy,
      signIn: e.signIn,
    };
  const live = await grantsOfUser(fromPublicId("user", d.userID), now);
  const lifeMs =
    grantExpiry(e.realms, now.getTime(), AI_CONNECTOR_GRANT_DAYS).getTime() - now.getTime();
  return {
    outcome: "consent",
    redirectUrl: null,
    client: viewOf(e.client),
    academy,
    scopes: e.offered,
    expiresInDays: Math.max(1, Math.ceil(lifeMs / DAY_MS)),
    expiresInHours: Math.max(1, Math.ceil(lifeMs / 3_600_000)),
    writeScopes: e.offered.filter(isWriteScope),
    signIn: null,
    stepUp: stepUpView(e, now),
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
  const d = await assertDecider(a, origin);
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
  if (e.kind === "sign_in")
    throw coded.failedPrecondition(
      "identity_oauth_sign_in_required",
      e.signIn.reason === "sso"
        ? "sign in through your organization's identity provider first"
        : "sign in again first",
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
  // A write scope (or a realm's second factor) needs a factor proved in the realm's window, by
  // this session itself: nothing the request carries counts (ACA-2715, T2 and T5).
  const need = consentStepUp(chosen.scopes, e.verdict, e.session, now.getTime());
  if (need)
    throw coded.permissionDenied(
      "identity_oauth_step_up_required",
      need.strong
        ? "confirm it's you with your authenticator app, a backup code or your passkey first"
        : "confirm it's you first",
    );
  if (!(await signingReady()))
    throw coded.failedPrecondition(
      "identity_oauth_unavailable",
      "connecting apps is not available right now",
    );
  const userUuid = fromPublicId("user", d.userID);
  const proof = factorProvedAt(e.session, e.verdict.strong);
  const { id, replaced } = await createGrant({
    userUuid,
    tenantId: d.tenantID,
    clientId: e.client.id,
    scopes: chosen.scopes,
    resource: e.request.resource,
    expiresAt: grantExpiry(e.realms, now.getTime(), AI_CONNECTOR_GRANT_DAYS),
    signedInWith: e.session.signInMethod,
    stepUpAt: proof === null ? null : new Date(proof),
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
  changes.push(
    { field: "signedInWith", after: e.session.signInMethod ?? "unknown", class: "internal" },
    { field: "steppedUp", after: proof !== null, class: "internal" },
    { field: "realms", after: e.realms.map((r) => r.kind), class: "internal" },
  );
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
