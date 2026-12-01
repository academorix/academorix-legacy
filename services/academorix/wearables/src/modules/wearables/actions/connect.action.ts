// Academorix file contract:
// Purpose: connect, part of this unit.
// Boundary: what connect declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md

import { fromPublicId, newPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import {
  checkCanConnect,
  FOOTBAR_CONSENT_TEXT_VERSION,
  WEARABLE_PROVIDERS,
  type SportKey,
} from "@academorix/domain";
import {
  exchangeCode,
  FootbarOAuthError,
  startAuthorization,
  toStoredTokens,
} from "@academorix/footbar";
import { api, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";

import type { AuthData } from "#lib/auth-data";
import type { ActionContext, ActionResult, Em } from "#lib/kit/action";
import { tenantCaller } from "#lib/authz";
import { guard, coded } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { sha256Hex } from "@academorix/backend-kit/token-crypto";
import { gate } from "../functions/gate.function";
import { athleteAccess, requireForAthlete } from "../access/athlete-access.policy";
import {
  connectBlockedReason,
  consentGiverReads,
  requireConsentGiver,
  requireConsentWithdrawer,
} from "../access/consent-giver.policy";
import { recordAudit, recordSystemAudit } from "../functions/audit-publish.function";
import { refusedRaw, type RateLimitRule } from "#lib/rate-limit";
import { idempotencyStore } from "../../../infra/cache";
import { fakeProviders } from "#lib/provider-mode";
import {
  footbarClientSecret,
  footbarConfig,
  footbarFetch,
  tokenKeyring,
} from "../services/footbar-config.service";
import {
  ConnectionRow,
  ConsentRow,
  SessionRow,
  EptsRow,
  type Connection,
} from "../../../database/entities/entities";
import { wearableConnectionChanged } from "../events/wearable-events.event";
import { familyConsented, requireFamilyConsent } from "../services/family-consent.service";
import { clientFor, sealTokens } from "../services/footbar-client.service";
import { publicLimits } from "../services/limits.service";
import { getOrm } from "../../../database/orm";
import { academyName, userNames } from "../functions/names.function";
import {
  importSession,
  names,
  type EventSource,
  schedulingEvents,
} from "../services/sessions.service";

/*
 * Connecting Footbar (OAuth 2 authorization code + PKCE S256):
 *
 *   connect   consent recorded · PKCE + state created · {state hash, sealed verifier, tenant,
 *             athlete, user} stored for 10 min · the authorize URL returned
 *   callback  PUBLIC https GET (Footbar redirects the browser; no session): state checked and
 *             consumed once · the family consent re-checked (withdrawn: failed, no exchange,
 *             nothing sealed) · the code exchanged server-side with FootbarClientSecret (the code
 *             lives 60 s) · tokens sealed · recent sessions imported · 302 to
 *             academorix://integrations/footbar/connected?state=…
 *   confirm   the app, back from the browser, reads the outcome for its state
 *   disconnect tokens purged, sync stopped, imported data kept or deleted (the academy's choice)
 *
 * The verifier and state never leave the backend; tokens never reach a client or a log.
 */

const STATE_TTL_MS = 10 * 60_000;
const APP_RETURN = "academorix://integrations/footbar/connected";

export interface WearableConnectionViewWire {
  athleteId: string;
  athleteName: string;
  provider: string;
  status: string | null;
  connection: {
    id: string;
    scope: string;
    connectedAt: string | null;
    lastSyncAt: string | null;
    statusReason: string | null;
    connectedByName: string;
  } | null;
  canConnect: boolean;
  blockedReason: string | null;
  consent: { granted: boolean; byName: string | null; at: string | null };
  academyName: string;
  sessionCount: number;
}

/** What `viewRead` reads inside the transaction (names are added after it, see `finishConnectionView`). */
export interface ConnectionViewRead {
  tenantId: string;
  athleteId: string;
  provider: string;
  status: string | null;
  connection: {
    id: string;
    scope: string;
    connectedAt: string | null;
    lastSyncAt: string | null;
    statusReason: string | null;
    connectedBy: string;
  } | null;
  canConnect: boolean;
  blockedReason: string | null;
  consent: { granted: boolean; grantedBy: string | null; at: string | null };
  sessionCount: number;
}

async function viewRead(a: AuthData, em: Em, athleteId: string): Promise<ConnectionViewRead> {
  const acc = await athleteAccess(em, athleteId);
  await requireForAthlete(a, "wearables.view", acc);
  const c = await em.findOne(ConnectionRow, {
    athleteId: athleteId as never,
    provider: "footbar",
  });
  const consent = await em.findOne(
    ConsentRow,
    { athleteId: athleteId as never, provider: "footbar", revokedAt: null },
    { orderBy: { grantedAt: "desc" } },
  );
  const sessionCount = await em.count(SessionRow, { athleteId: athleteId as never });
  // Who may record the consent (ACA-2674: from 18 the athlete, under 18 a guardian, flag on).
  const giverBlocked = await connectBlockedReason(a, acc, await consentGiverReads.flag());
  const blocked = giverBlocked ?? checkCanConnect("footbar", acc.sports as SportKey[]);
  return {
    tenantId: a.tenantID!,
    athleteId,
    provider: "footbar",
    status: c && c.status !== "pending" ? c.status : null,
    connection:
      c && c.status !== "pending"
        ? {
            id: c.id,
            scope: c.scope,
            connectedAt: c.connectedAt?.toISOString() ?? null,
            lastSyncAt: c.lastSyncAt?.toISOString() ?? null,
            statusReason: c.statusReason ?? null,
            connectedBy: c.connectedBy,
          }
        : null,
    canConnect: blocked === null,
    blockedReason: blocked,
    consent: {
      granted: !!consent,
      grantedBy: consent?.grantedBy ?? null,
      at: consent?.grantedAt.toISOString() ?? null,
    },
    sessionCount,
  };
}

/** The names come from their owners after the transaction (people, identity, tenancy). */
export async function finishConnectionView(
  read: ConnectionViewRead,
): Promise<WearableConnectionViewWire> {
  const { tenantId, ...v } = read;
  const { athleteId } = v;
  const [athletes, users, academy] = await Promise.all([
    names(tenantId, [athleteId]),
    userNames([v.connection?.connectedBy, v.consent.grantedBy]),
    academyName(tenantId),
  ]);
  const nameOf = (id: string | null) => (id ? (users.get(id) ?? "Unknown") : null);
  return {
    ...v,
    athleteName: athletes.get(athleteId) ?? "",
    connection: v.connection
      ? {
          id: v.connection.id,
          scope: v.connection.scope,
          connectedAt: v.connection.connectedAt,
          lastSyncAt: v.connection.lastSyncAt,
          statusReason: v.connection.statusReason,
          connectedByName: nameOf(v.connection.connectedBy)!,
        }
      : null,
    consent: {
      granted: v.consent.granted,
      byName: nameOf(v.consent.grantedBy),
      at: v.consent.at,
    },
    academyName: academy,
  };
}

async function view(a: AuthData, athleteId: string): Promise<WearableConnectionViewWire> {
  const orm = await getOrm();
  const v = await withTenant(orm, a, (em) => viewRead(a, em, athleteId));
  return finishConnectionView(v);
}

/** `fromPublicId` of the path's athlete id: a malformed id is refused before a connection is used. */
export function prepareAthleteId(req: { athleteId: string }): string {
  fromPublicId("athlete", req.athleteId);
  return req.athleteId;
}

/** One athlete's Footbar link as the family / athlete / coach sees it (the transaction's part). */
export async function footbarStatusHandler(
  { a, em }: ActionContext,
  _req: { athleteId: string },
  athleteId: string,
): Promise<ConnectionViewRead> {
  return viewRead(a, em, athleteId);
}

export interface ConnectStartWire {
  authorizeUrl: string;
  state: string;
  expiresAt: string;
  sandbox: boolean;
}

interface ConnectRequest {
  idempotencyKey?: Header<"Idempotency-Key">;
  athleteId: string;
  /** The "Share Footbar data with <academy>" consent; must be true. */
  consent: boolean;
  /**
   * The consent wording version the app showed (`FOOTBAR_CONSENT_TEXT_VERSION`). Recorded on the
   * consent; a yes against other words is refused. An app that does not send it records none.
   */
  shownTextVersion?: string | null;
}

/** A preview's authorize URL: the registered callback with a sandbox code and the state. */
export function previewAuthorizeUrl(redirectUri: string, state: string): string {
  const u = new URL(redirectUri);
  u.searchParams.set("code", "preview-sandbox-code");
  u.searchParams.set("state", state);
  return u.toString();
}

/** Record the consent and start the authorization: returns the Footbar authorize URL. */
export const connectFootbar = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/wearables/footbar/connect" },
  async (req: ConnectRequest): Promise<ConnectStartWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("wearables", a.tenantID);
      fromPublicId("athlete", req.athleteId);
      if (req.consent !== true)
        throw coded.invalidArgument(
          "wearables_data_sharing_consent_is_required",
          "the data-sharing consent is required",
        );
      // A yes is never recorded against words other than the ones the person read (ACA-934):
      // when the app says which wording it showed and the wording has moved on, the consent is
      // refused so the app is updated and shows the new words.
      if (req.shownTextVersion != null && req.shownTextVersion !== FOOTBAR_CONSENT_TEXT_VERSION)
        throw coded.failedPrecondition(
          "wearables_consent_wording_changed",
          "The consent wording changed. Update the app and read it again.",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "connectFootbar",
          key: req.idempotencyKey,
        },
        async () => {
          const cfg = footbarConfig();
          if (!cfg.clientId || !cfg.redirectUri)
            throw coded.failedPrecondition(
              "wearables_footbar_is_not_configured_for_this_environment",
              "Footbar is not configured for this environment",
            );
          const orm = await getOrm();
          const now = new Date();
          // The from-18 rule (ACA-2674, flag wearables.footbarConsentFromEighteen): on, only the
          // athlete records it from 18 and only a guardian under 18; off, whoever holds
          // wearables.connect (consent-giver.policy.ts). Read once per request.
          const fromEighteen = await consentGiverReads.flag();
          // First-use family consent (owner decision of 27 Nov 2026): asked once the caller is
          // known to reach the athlete, so another family's child stays not_found.
          await withTenant(orm, a, async (em) =>
            requireConsentGiver(a, await athleteAccess(em, req.athleteId), fromEighteen),
          );
          await requireFamilyConsent(a, req.athleteId);
          const { connectionId, scopePath } = await withTenant(orm, a, async (em) => {
            const acc = await athleteAccess(em, req.athleteId);
            await requireConsentGiver(a, acc, fromEighteen);
            const why = checkCanConnect("footbar", acc.sports as SportKey[]);
            if (why) throw coded.failedPrecondition("wearables_connect_not_allowed_now", why);
            const consent = em.create(ConsentRow, {
              id: newPublicId("dataConsent") as never,
              tenantId: a.tenantID as never,
              athleteId: req.athleteId as never,
              provider: "footbar",
              grantedBy: a.userID as never,
              grantedAt: now,
              textVersion: req.shownTextVersion ?? null,
            });
            let c = await em.findOne(ConnectionRow, {
              athleteId: req.athleteId as never,
              provider: "footbar",
            });
            if (!c)
              c = em.create(ConnectionRow, {
                id: newPublicId("connection") as never,
                tenantId: a.tenantID as never,
                athleteId: req.athleteId as never,
                provider: "footbar",
                status: "pending",
                scope: WEARABLE_PROVIDERS.footbar.scope,
                connectedBy: a.userID as never,
                consentId: consent.id as never,
                createdAt: now,
                updatedAt: now,
              });
            else Object.assign(c, { consentId: consent.id, connectedBy: a.userID, updatedAt: now });
            await em.flush();
            return { connectionId: c.id, scopePath: acc.scopePath ?? "root" };
          });
          const pkce = await startAuthorization({
            clientId: cfg.clientId,
            redirectUri: cfg.redirectUri,
            scope: WEARABLE_PROVIDERS.footbar.scope,
            baseUrl: cfg.baseUrl,
          });
          const expiresAt = new Date(now.getTime() + STATE_TTL_MS);
          const sealed = tokenKeyring().seal(
            pkce.codeVerifier,
            `footbar-verifier:${sha256Hex(pkce.state)}`,
          );
          await withGlobal(orm, (em) =>
            em.execute(
              `INSERT INTO oauth_states (state_hash, tenant_id, connection_id, athlete_id, user_id,
                 verifier_key_id, verifier_blob, expires_at, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, now())`,
              [
                sha256Hex(pkce.state),
                fromPublicId("tenant", a.tenantID),
                fromPublicId("connection", connectionId),
                fromPublicId("athlete", req.athleteId),
                fromPublicId("user", a.userID),
                sealed.keyId,
                sealed.blob,
                expiresAt,
              ],
            ),
          );
          await recordAudit(a, a.tenantID, {
            action: "wearable_connection.consented",
            scopePath,
            target: {
              type: "wearable_connection",
              id: connectionId,
              athleteId: req.athleteId,
              label: "Footbar",
            },
            idempotencyKey: req.idempotencyKey ?? null,
          });
          return {
            // A preview's sandbox (row 14.25) has no Footbar sign-in page: the browser goes
            // straight to our callback, whose code exchange the recorded Footbar answers.
            authorizeUrl: fakeProviders()
              ? previewAuthorizeUrl(cfg.redirectUri, pkce.state)
              : pkce.url,
            state: pkce.state,
            expiresAt: expiresAt.toISOString(),
            sandbox: cfg.sandbox,
          };
        },
      );
    }),
);

interface PendingState {
  tenant_id: string;
  connection_id: string;
  athlete_id: string;
  user_id: string;
  verifier_key_id: string;
  verifier_blob: string;
  state_hash: string;
}

export interface CallbackOutcome {
  status: 302 | 400;
  location: string | null;
  outcome: "connected" | "failed" | "invalid";
}

const back = (state: string, error?: string) =>
  `${APP_RETURN}?state=${encodeURIComponent(state)}${error ? `&error=${encodeURIComponent(error)}` : ""}`;

/** The callback's typed error when the child's family consent no longer stands. */
export const FAMILY_CONSENT_CALLBACK_ERROR = "family_consent_required";

/** Whether the family consent stands; an unanswered question counts as no (fail closed). */
async function stillConsented(tenantId: string, athleteId: string): Promise<boolean> {
  try {
    return (await familyConsented(tenantId, [athleteId])).has(athleteId);
  } catch (e) {
    warn("footbar callback: family consent unanswered", {
      error: e instanceof Error ? e.name : "unknown",
    });
    return false;
  }
}

/**
 * The callback's logic (exported for tests with recorded token responses). The state is
 * consumed atomically, so a replayed callback can't exchange a second code.
 */
export async function handleFootbarCallback(
  q: { code?: string | null; state?: string | null; error?: string | null },
  events: EventSource = schedulingEvents,
): Promise<CallbackOutcome> {
  const state = q.state ?? "";
  if (!state || state.length > 200) return { status: 400, location: null, outcome: "invalid" };
  const orm = await getOrm();
  const hash = sha256Hex(state);
  const rows = await withGlobal(orm, (em) =>
    em.execute<PendingState[]>(
      `UPDATE oauth_states SET completed_at = now()
        WHERE state_hash = ? AND completed_at IS NULL AND expires_at > now()
        RETURNING tenant_id::text, connection_id::text, athlete_id::text, user_id::text,
                  verifier_key_id, verifier_blob, state_hash`,
      [hash],
    ),
  );
  const p = rows[0];
  if (!p) return { status: 400, location: null, outcome: "invalid" };
  const tenantId = toPublicId("tenant", p.tenant_id);
  const connectionId = toPublicId("connection", p.connection_id);
  const athleteId = toPublicId("athlete", p.athlete_id);
  const finish = (outcome: "connected" | "failed") =>
    withGlobal(orm, (em) =>
      em.execute("UPDATE oauth_states SET outcome = ? WHERE state_hash = ?", [outcome, hash]),
    );
  if (q.error || !q.code) {
    await finish("failed");
    return { status: 302, location: back(state, q.error ?? "cancelled"), outcome: "failed" };
  }
  // First-use family consent (owner decision of 27 Nov 2026; round-2 review): a connect started
  // before a withdrawal never finishes. The code is not exchanged and nothing is sealed.
  const withdrawn = async (): Promise<CallbackOutcome> => {
    await finish("failed");
    return { status: 302, location: back(state, FAMILY_CONSENT_CALLBACK_ERROR), outcome: "failed" };
  };
  if (!(await stillConsented(tenantId, athleteId))) return withdrawn();
  const cfg = footbarConfig();
  try {
    const verifier = tokenKeyring().open(
      { keyId: p.verifier_key_id, blob: p.verifier_blob },
      `footbar-verifier:${hash}`,
    );
    const t = await exchangeCode({
      fetch: footbarFetch,
      clientId: cfg.clientId,
      clientSecret: footbarClientSecret(),
      code: q.code,
      codeVerifier: verifier,
      redirectUri: cfg.redirectUri,
      baseUrl: cfg.baseUrl,
    });
    // Withdrawn while the code was exchanged: the tokens are dropped unsealed, never stored.
    if (!(await stillConsented(tenantId, athleteId))) return withdrawn();
    const tokens = toStoredTokens(t, Date.now());
    const now = new Date();
    const conn = await withTenant(orm, { tenantID: tenantId }, async (em) => {
      const c = await em.findOneOrFail(ConnectionRow, { id: connectionId as never });
      Object.assign(c, sealTokens(connectionId, tokens), {
        status: "connected",
        scope: tokens.scope || c.scope,
        externalUserId: tokens.externalUserId,
        connectedBy: toPublicId("user", p.user_id),
        connectedAt: now,
        statusReason: null,
        updatedAt: now,
      });
      await em.flush();
      return c;
    });
    await withGlobal(orm, (em) =>
      em.execute(
        `INSERT INTO footbar_users (external_user_id, connection_id, tenant_id) VALUES (?, ?, ?)
         ON CONFLICT DO NOTHING`,
        [tokens.externalUserId, p.connection_id, p.tenant_id],
      ),
    );
    await finish("connected");
    await wearableConnectionChanged.publish({
      version: 1,
      dedupeKey: `xcn:${connectionId}:connected:${now.getTime()}`,
      tenantId,
      connectionId,
      athleteId,
      provider: "footbar",
      kind: "connected",
      reason: null,
      notifyUserIds: [conn.connectedBy],
      occurredAt: now.toISOString(),
    });
    await recordSystemAudit(tenantId, "Footbar OAuth callback", {
      action: "wearable_connection.connected",
      scopePath: "root",
      target: { type: "wearable_connection", id: connectionId, athleteId, label: "Footbar" },
    });
    await importRecent(tenantId, conn, events);
    return { status: 302, location: back(state), outcome: "connected" };
  } catch (e) {
    await finish("failed");
    warn("footbar connect failed", {
      connectionId,
      error: e instanceof FootbarOAuthError ? e.error : e instanceof Error ? e.name : "unknown",
    });
    return { status: 302, location: back(state, "connect_failed"), outcome: "failed" };
  }
}

/** First sync after connecting: the newest sessions (budget-aware; webhooks take over after). */
async function importRecent(tenantId: string, conn: Connection, events: EventSource, max = 5) {
  try {
    // No family consent (owner decision of 27 Nov 2026): nothing about the child is imported.
    if (!(await familyConsented(tenantId, [conn.athleteId])).has(conn.athleteId)) return;
    const client = clientFor(tenantId, conn.id, { maxAttempts: 2 });
    const page = await client.sessions(1);
    for (const item of page.results.slice(0, max)) {
      const detail = await client.session(item.id);
      await importSession(tenantId, conn, detail, events);
    }
    const orm = await getOrm();
    await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.nativeUpdate(ConnectionRow, { id: conn.id as never }, { lastSyncAt: new Date() }),
    );
  } catch (e) {
    warn("footbar initial import skipped", {
      connectionId: conn.id,
      error: e instanceof Error ? e.name : "unknown",
    });
  }
}

/** OAuth callbacks per network (L.6): a person needs one or two; a state guesser is stopped. */
export const CALLBACK_RULE: RateLimitRule = {
  bucket: "footbar-callback-ip",
  max: 30,
  windowMs: 10 * 60_000,
};

/** `GET /integrations/footbar/callback/` — PUBLIC by necessity (Footbar redirects the browser here). */
export const footbarCallback = api.raw(
  {
    expose: true,
    auth: false,
    method: "GET",
    path: "/integrations/footbar/callback",
    sensitive: true,
  },
  async (req, resp) => {
    if (await refusedRaw(publicLimits, CALLBACK_RULE, req.headers, resp)) return;
    const url = new URL(req.url ?? "/", "http://callback.local");
    let r: CallbackOutcome;
    try {
      r = await handleFootbarCallback({
        code: url.searchParams.get("code"),
        state: url.searchParams.get("state"),
        error: url.searchParams.get("error"),
      });
    } catch {
      r = { status: 400, location: null, outcome: "invalid" };
    }
    resp.setHeader("cache-control", "no-store");
    if (r.location) {
      resp.statusCode = 302;
      resp.setHeader("location", r.location);
      resp.end();
    } else {
      resp.statusCode = 400;
      resp.setHeader("content-type", "text/plain; charset=utf-8");
      resp.end("This Footbar link has expired. Start again from the Academorix app.");
    }
  },
);

interface ConfirmRequest {
  athleteId: string;
  state: string;
}

/** Back from the browser: the connection's state for that attempt. */
export const confirmFootbarConnect = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/wearables/footbar/confirm" },
  async (req: ConfirmRequest): Promise<WearableConnectionViewWire & { outcome: string | null }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("wearables", a.tenantID);
      fromPublicId("athlete", req.athleteId);
      const orm = await getOrm();
      const rows = await withGlobal(orm, (em) =>
        em.execute<
          { outcome: string | null; tenant_id: string; athlete_id: string; user_id: string }[]
        >(
          `SELECT outcome, tenant_id::text, athlete_id::text, user_id::text FROM oauth_states WHERE state_hash = ?`,
          [sha256Hex(req.state ?? "")],
        ),
      );
      const s = rows[0];
      if (
        !s ||
        toPublicId("tenant", s.tenant_id) !== a.tenantID ||
        toPublicId("athlete", s.athlete_id) !== req.athleteId ||
        toPublicId("user", s.user_id) !== a.userID
      )
        throw coded.notFound("wearables_connect_attempt_not_found", "connect attempt not found");
      return { ...(await view(a, req.athleteId)), outcome: s.outcome };
    }),
);

export interface DisconnectRequest {
  idempotencyKey?: Header<"Idempotency-Key">;
  athleteId: string;
  /** false also deletes the imported sessions and EPTS aggregates. */
  keepImported: boolean;
}

/** `fromPublicId` of the athlete id, before the replay lookup. */
export function prepareDisconnect(req: DisconnectRequest): string {
  fromPublicId("athlete", req.athleteId);
  return req.athleteId;
}

/** What `disconnectFootbarHandler` hands to `afterDisconnect` and `finishDisconnect`. */
export interface DisconnectDone {
  a: AuthData;
  now: Date;
  connectionId: string;
  connectedBy: string;
  athleteId: string;
}

/** Purge the tokens, stop the sync, apply the retention choice (the transaction's part). */
export async function disconnectFootbarHandler(
  { a, em }: ActionContext,
  req: DisconnectRequest,
  _athleteId: string,
): Promise<ActionResult<DisconnectDone>> {
  const now = new Date();
  const acc = await athleteAccess(em, req.athleteId);
  // Disconnecting withdraws the consent: flag on, the adult athlete may too, and a guardian of an
  // adult athlete may not (ACA-2674, consent-giver.policy.ts).
  await requireConsentWithdrawer(a, acc, await consentGiverReads.flag());
  const c = await em.findOne(ConnectionRow, {
    athleteId: req.athleteId as never,
    provider: "footbar",
  });
  if (!c)
    throw coded.notFound(
      "wearables_no_footbar_connection_for_this_athlete",
      "no Footbar connection for this athlete",
    );
  await purgeConnection(em, c, "Disconnected", now);
  if (!req.keepImported) {
    const ids = (await em.find(SessionRow, { connectionId: c.id as never })).map((s) => s.id);
    if (ids.length) await em.nativeDelete(EptsRow, { wearableSessionId: { $in: ids as never[] } });
    await em.nativeDelete(SessionRow, { connectionId: c.id as never });
  }
  await em.nativeUpdate(
    ConsentRow,
    { athleteId: req.athleteId as never, provider: "footbar", revokedAt: null },
    { revokedAt: now },
  );
  await em.flush();
  return {
    out: { a, now, connectionId: c.id, connectedBy: c.connectedBy, athleteId: req.athleteId },
    audit: {
      scopePath: acc.scopePath ?? "root",
      target: {
        type: "wearable_connection",
        id: c.id,
        athleteId: req.athleteId,
        label: "Footbar",
      },
      changes: [{ field: "keepImported", after: req.keepImported, class: "internal" }],
    },
  };
}

/** After the commit and before the audit line: the global user row goes, then the event. */
export async function afterDisconnect(
  a: AuthData & { tenantID: string },
  _req: DisconnectRequest,
  done: DisconnectDone,
): Promise<void> {
  const orm = await getOrm();
  await withGlobal(orm, (em) =>
    em.execute("DELETE FROM footbar_users WHERE connection_id = ?", [
      fromPublicId("connection", done.connectionId),
    ]),
  );
  await wearableConnectionChanged.publish({
    version: 1,
    dedupeKey: `xcn:${done.connectionId}:revoked:${done.now.getTime()}`,
    tenantId: a.tenantID,
    connectionId: done.connectionId,
    athleteId: done.athleteId,
    provider: "footbar",
    kind: "revoked",
    reason: "Disconnected",
    notifyUserIds: [done.connectedBy],
    occurredAt: done.now.toISOString(),
  });
}

/** The answer, still inside the replay: the athlete's view as it is now. */
export function finishDisconnect(done: DisconnectDone): Promise<WearableConnectionViewWire> {
  return view(done.a, done.athleteId);
}

/** Tokens gone, status revoked. Caller flushes. */
export async function purgeConnection(
  _em: unknown,
  c: Connection,
  reason: string,
  now: Date,
): Promise<void> {
  Object.assign(c, {
    status: "revoked",
    statusReason: reason,
    tokenBlob: null,
    tokenKeyId: null,
    tokenExpiresAt: null,
    updatedAt: now,
  });
}
