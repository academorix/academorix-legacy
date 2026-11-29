import { createHash, randomBytes } from "node:crypto";

import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import {
  AI_CONNECTOR_GRANT_DAYS,
  AI_CONNECTOR_SCOPES,
  cleanConnectorClientName,
  CONNECTOR_CLIENT_ID,
  RETENTION_WINDOWS,
  validateConnectorScopes,
  type AiConnectorScope,
} from "@academorix/domain";
import type { InferEntity } from "@mikro-orm/core";
import { api, type Header, type Query } from "encore.dev/api";
import { error as logError } from "encore.dev/log";
import { ai, config } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { tenantCaller } from "../../lib/authz";
import { envConfig } from "../../lib/env-config";
import { guard, coded } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { oauthDiscoveryOn } from "../../platform/identity/oauth/config";
import { profileOf } from "./agent/profile";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import { mayManageGrants, mayMintPastedToken, PASTED_TOKEN_RETIRED } from "./connectors/retirement";
import { AssistantConnectorGrantRow } from "./entities";
import { callerIsMinorAthlete } from "./minors";
import { getOrm } from "./orm";
import { retentionWindowDays } from "./retention-window";
import { aiRoleExcluded } from "./role-rule";

/*
 * Outside assistants: consent before a family connects their own AI assistant to the billing MCP
 * endpoint (mcp/legacy.ts), behind `ai.connectors.consent` (on in staging and production, off in development,
 * `onFromLaunch` in packages/academorix/api/src/flags.ts; off = every endpoint here answers
 * not_found and the MCP server behaves exactly as before).
 *
 *   GET    /assistant/connectors/consent?client=&name=   what the app may be offered (also what the
 *                                                        OAuth consent screen offers, through
 *                                                        identity's `offeredScopes`)
 *   POST   /assistant/connectors/grants                  Allow: a scoped grant for 90 days and a
 *                                                        connector token (shown once, stored hashed);
 *                                                        refused where the pasted token is retired
 *   GET    /assistant/connectors/grants                  Connected apps: the caller's live grants
 *   DELETE /assistant/connectors/grants/:id              Revoke (the caller's own grant only)
 *
 * List and revoke stay open where the pasted token is retired even with the consent off: a kept
 * token still works there through its live grant, so the person can always see and revoke it.
 *
 * The pasted token is retired where OAuth is on for the academy (ACA-2726,
 * connectors/retirement.ts): no new token is minted (the app's sheet is the OAuth consent screen),
 * a token minted before keeps working through its live grant until it expires or is revoked, and
 * then the session endpoint refuses every message there. Off (production today), nothing changes.
 *
 * Scopes are billing.read and bookings.with_confirmation; paying is never a scope. Every grant,
 * use and revoke is audited (ids, the app's name, scopes; never a token). The grant lives in the
 * caller's academy (tenant from the session) and is theirs alone: anyone else gets not_found.
 */

const DAY = 86_400_000;
/** Expired or revoked grants are kept this long for Connected apps' history, then purged. */
export const CONNECTOR_GRANT_PURGE_DAYS =
  RETENTION_WINDOWS["retention.connectors.purgeDays"].default;

type Caller = AuthData & { tenantID: string; userID: string };

export interface ConnectorGrantWire {
  id: string;
  clientId: string;
  clientName: string;
  scopes: AiConnectorScope[];
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
}

export interface ConnectorConsentWire {
  clientId: string;
  clientName: string;
  /** What the app may be allowed (the person picks; at least one). */
  scopes: AiConnectorScope[];
  /** The grant lasts this many days. */
  expiresInDays: number;
  /** A live grant for this app already exists (Allow replaces it). */
  connected: boolean;
  /**
   * The academy connects outside assistants with OAuth (ACA-2726): Allow here mints no pasted
   * token any more; the person adds Academorix in the assistant and approves it there instead.
   */
  pastedTokenRetired: boolean;
}

export interface ConnectorGrantCreated {
  grant: ConnectorGrantWire;
  /** The connector token: shown once, given to the outside assistant; only its hash is kept. */
  token: string;
}

/** SHA-256 hex of a connector token. */
export const hashConnectorToken = (token: string): string =>
  createHash("sha256").update(token, "utf8").digest("hex");

const wire = (r: InferEntity<typeof AssistantConnectorGrantRow>): ConnectorGrantWire => ({
  id: r.id,
  clientId: r.clientId,
  clientName: r.clientName,
  scopes: r.scopes as AiConnectorScope[],
  createdAt: r.createdAt.toISOString(),
  expiresAt: r.expiresAt.toISOString(),
  lastUsedAt: r.lastUsedAt ? r.lastUsedAt.toISOString() : null,
});

/** Whether `ai.connectors.consent` is on for this caller's academy. */
export async function connectorsOn(a: AuthData): Promise<boolean> {
  return (await config.capabilityFlag({ key: "ai.connectors.consent" }, { authData: a })).on;
}

/** Identity's per-academy OAuth flag (services/platform/identity/oauth/standing.ts `OAUTH_FLAG`). */
const OAUTH_FLAG = "ai.oauth";

/**
 * Whether the pasted connector token is retired in this caller's academy (ACA-2726): this
 * environment serves the OAuth authorization server and `ai.oauth` is on for the academy.
 * Production stays false until the switch-on (`OAUTH_DISCOVERY_ON.production`). A flag read that
 * fails counts as retired: no token is minted and the session alone reaches nothing on a guess.
 */
export async function pastedTokenRetired(a: AuthData): Promise<boolean> {
  if (!oauthDiscoveryOn(envConfig())) return false;
  try {
    return (await config.capabilityFlag({ key: OAUTH_FLAG }, { authData: a })).on;
  } catch {
    return true;
  }
}

/** not_found while the flag is off or AI is not for this member at all. */
async function assertOpen(a: AuthData): Promise<void> {
  if (!(await connectorsOn(a)) || aiRoleExcluded(a.grants) || (await callerIsMinorAthlete()))
    throw coded.notFound("assistant_not_found", "not found");
}

/**
 * Connected apps' list and revoke: open wherever a kept token can still work, the consent on OR
 * the pasted token retired (`mayManageGrants`). With OAuth on and the consent off an old token
 * still reaches the tools through its live grant (mcp/legacy.ts), so the person must still see and
 * revoke it. The role and minor checks stay; consent and minting stay behind `assertOpen`.
 */
async function assertManageOpen(a: AuthData): Promise<void> {
  if (aiRoleExcluded(a.grants) || (await callerIsMinorAthlete()))
    throw coded.notFound("assistant_not_found", "not found");
  const facts = { consentOn: await connectorsOn(a), retired: await pastedTokenRetired(a) };
  if (!mayManageGrants(facts)) throw coded.notFound("assistant_not_found", "not found");
}

const scopePath = (a: AuthData) => a.grantedPaths[0]?.split(".")[0] ?? "academy";

function client(id: string | undefined, name: string | undefined) {
  const clientId = (id ?? "").trim().toLowerCase();
  if (!CONNECTOR_CLIENT_ID.test(clientId))
    throw coded.invalidArgument(
      "assistant_client_is_2_64_lower_case_letters",
      "client is 2–64 lower-case letters, digits, . _ or -",
    );
  return { clientId, clientName: cleanConnectorClientName(name, clientId) };
}

const live = (now: Date) => ({ revokedAt: null, expiresAt: { $gt: now } });

export const connectorConsent = api(
  { expose: true, auth: true, method: "GET", path: "/assistant/connectors/consent" },
  async (req: { client: Query<"client">; name?: Query<"name"> }): Promise<ConnectorConsentWire> =>
    guard(async () => {
      const a = tenantCaller() as Caller;
      await assertOpen(a);
      const c = client(req.client, req.name);
      const connected = await withTenant(await getOrm(), { tenantID: a.tenantID }, (em) =>
        em.count(AssistantConnectorGrantRow, {
          userId: a.userID,
          clientId: c.clientId,
          ...live(new Date()),
        }),
      );
      return {
        ...c,
        scopes: [...AI_CONNECTOR_SCOPES],
        expiresInDays: AI_CONNECTOR_GRANT_DAYS,
        connected: connected > 0,
        pastedTokenRetired: await pastedTokenRetired(a),
      };
    }),
);

interface CreateGrantRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  clientId: string;
  clientName?: string;
  scopes: string[];
}

export const createConnectorGrant = api(
  { expose: true, auth: true, method: "POST", path: "/assistant/connectors/grants" },
  async (req: CreateGrantRequest): Promise<ConnectorGrantCreated> =>
    guard(async () => {
      const a = tenantCaller() as Caller;
      await assertOpen(a);
      // The billing tools are a family's: only a guardian connects an assistant to them.
      if (!profileOf(a).family)
        throw coded.permissionDenied(
          "assistant_only_family_member_can_connect_outside_assistant",
          "only a family member can connect an outside assistant",
        );
      // ACA-2726: where OAuth is on, the assistant connects with OAuth; no pasted token any more.
      if (!mayMintPastedToken({ retired: await pastedTokenRetired(a) }))
        throw coded.failedPrecondition(
          PASTED_TOKEN_RETIRED,
          "Outside assistants now connect without a code: add Academorix in the assistant and approve it in the app.",
        );
      const bad = validateConnectorScopes(req.scopes);
      if (bad) throw coded.invalidArgument("assistant_connector_invalid_input", bad);
      // DPIA C11: outside assistants are Academorix AI; the academy's switch must be on.
      const on = await ai.availability();
      if (!on.on)
        throw coded.failedPrecondition(
          "assistant_ai_unavailable",
          on.message ?? "Academorix AI is turned off",
        );
      const c = client(req.clientId, req.clientName);
      const scopes = [...new Set(req.scopes as AiConnectorScope[])];
      // The token is a credential and only its hash is kept: it is never stored in the idempotency
      // body. The call that ran answers with it (shown once); a replay cannot, and says so.
      let minted: string | undefined;
      const stored = await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `connectorGrant:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          const token = `acn_${randomBytes(32).toString("base64url")}`;
          const now = new Date();
          const { row, replaced } = await withTenant(
            await getOrm(),
            { tenantID: a.tenantID },
            async (em) => {
              // The expiry purge and member erasure visit every academy listed here.
              await em.execute(
                "INSERT INTO known_tenants (tenant_id, first_seen_at) VALUES (?, now()) ON CONFLICT DO NOTHING",
                [fromPublicId("tenant", a.tenantID)],
              );
              // A new consent for the same app replaces the old one (one live grant per app).
              const n = await em.nativeUpdate(
                AssistantConnectorGrantRow,
                { userId: a.userID, clientId: c.clientId, ...live(now) },
                { revokedAt: now },
              );
              const created = em.create(AssistantConnectorGrantRow, {
                id: newPublicId("aiConnectorGrant"),
                tenantId: a.tenantID,
                userId: a.userID,
                clientId: c.clientId,
                clientName: c.clientName,
                scopes,
                tokenHash: hashConnectorToken(token),
                createdAt: now,
                expiresAt: new Date(now.getTime() + AI_CONNECTOR_GRANT_DAYS * DAY),
                lastUsedAt: null,
                revokedAt: null,
              });
              await em.flush();
              return { row: created, replaced: n };
            },
          );
          await recordAudit(a, a.tenantID, {
            action: "assistant.connector_granted",
            scopePath: scopePath(a),
            target: { type: "ai_connector_grant", id: row.id, label: row.clientName },
            changes: [
              { field: "scopes", after: scopes, class: "internal" },
              { field: "expiresAt", after: row.expiresAt.toISOString(), class: "internal" },
              ...(replaced ? [{ field: "replaced", after: replaced, class: "internal" }] : []),
            ],
            idempotencyKey: req.idempotencyKey,
          });
          minted = token;
          return { grant: wire(row) };
        },
      );
      if (minted === undefined)
        throw coded.alreadyExists(
          "assistant_connector_token_already_shown",
          "This connection was already created and its token is shown only once. Remove it under Connected assistants and connect again.",
        );
      return { grant: stored.grant, token: minted };
    }),
);

export const connectorGrants = api(
  { expose: true, auth: true, method: "GET", path: "/assistant/connectors/grants" },
  async (): Promise<{ grants: ConnectorGrantWire[] }> =>
    guard(async () => {
      const a = tenantCaller() as Caller;
      await assertManageOpen(a);
      const rows = await withTenant(await getOrm(), { tenantID: a.tenantID }, (em) =>
        em.find(
          AssistantConnectorGrantRow,
          { userId: a.userID, ...live(new Date()) },
          { orderBy: { createdAt: "desc" } },
        ),
      );
      return { grants: rows.map(wire) };
    }),
);

export const revokeConnectorGrant = api(
  { expose: true, auth: true, method: "DELETE", path: "/assistant/connectors/grants/:id" },
  async (req: { id: string }): Promise<{ grant: ConnectorGrantWire }> =>
    guard(async () => {
      const a = tenantCaller() as Caller;
      await assertManageOpen(a);
      const now = new Date();
      const out = await withTenant(await getOrm(), { tenantID: a.tenantID }, async (em) => {
        // The caller's own grant only: another member's (or another academy's) is not_found.
        const r = await em.findOne(AssistantConnectorGrantRow, { id: req.id, userId: a.userID });
        if (!r) return null;
        const already = r.revokedAt !== null;
        if (!already) {
          r.revokedAt = now;
          await em.flush();
        }
        return { r, already };
      });
      if (!out) throw coded.notFound("assistant_not_found", "not found");
      if (!out.already)
        await recordAudit(a, a.tenantID, {
          action: "assistant.connector_revoked",
          scopePath: scopePath(a),
          target: { type: "ai_connector_grant", id: out.r.id, label: out.r.clientName },
          changes: [{ field: "revokedAt", after: now.toISOString(), class: "internal" }],
        });
      return { grant: wire(out.r) };
    }),
);

// --- the MCP server's side ----------------------------------------------------------------------

export interface LiveConnectorGrant {
  id: string;
  clientName: string;
  scopes: AiConnectorScope[];
}

/**
 * The caller's live, unexpired, unrevoked grant for this connector token, or null. The tenant is
 * the session's; the token must be the caller's own (a token of another member finds nothing).
 */
export async function liveConnectorGrant(
  a: Caller,
  token: string | undefined,
): Promise<LiveConnectorGrant | null> {
  if (!token || token.length > 200) return null;
  const r = await withTenant(await getOrm(), { tenantID: a.tenantID }, (em) =>
    em.findOne(AssistantConnectorGrantRow, {
      tokenHash: hashConnectorToken(token),
      userId: a.userID,
      ...live(new Date()),
    }),
  );
  return r ? { id: r.id, clientName: r.clientName, scopes: r.scopes as AiConnectorScope[] } : null;
}

/** One tool call through a grant: last used, and audited (the tool's name, never its arguments). */
export async function recordConnectorUse(
  a: Caller,
  grant: LiveConnectorGrant,
  tool: string,
): Promise<void> {
  const now = new Date();
  await withTenant(await getOrm(), { tenantID: a.tenantID }, (em) =>
    em.nativeUpdate(AssistantConnectorGrantRow, { id: grant.id }, { lastUsedAt: now }),
  );
  await recordAudit(a, a.tenantID, {
    action: "assistant.connector_used",
    scopePath: scopePath(a),
    target: { type: "ai_connector_grant", id: grant.id, label: grant.clientName },
    changes: [{ field: "tool", after: tool, class: "internal" }],
  });
}

// --- expiry ---------------------------------------------------------------------------------------

/**
 * Internal: in every academy, delete grants that expired or were revoked more than 30 days ago.
 * An expired grant already stopped working at `expires_at` (every use checks it).
 */
export const purgeConnectorGrants = api(
  { expose: false, method: "POST", path: "/internal/assistant/connectors/purge" },
  async (req: { at?: string }): Promise<{ tenants: number; grants: number }> => {
    const now = req.at ? new Date(req.at) : new Date();
    const cutoff = new Date(
      now.getTime() - (await retentionWindowDays("retention.connectors.purgeDays")) * DAY,
    );
    const orm = await getOrm();
    const rows = await orm.em
      .fork()
      .getConnection()
      .execute<{ tenant_id: string }[]>("SELECT tenant_id::text AS tenant_id FROM known_tenants");
    const out = { tenants: 0, grants: 0 };
    for (const t of rows) {
      const tenantID = toPublicId("tenant", t.tenant_id);
      try {
        out.grants += await withTenant(orm, { tenantID }, (em) =>
          em.nativeDelete(AssistantConnectorGrantRow, {
            $or: [{ expiresAt: { $lt: cutoff } }, { revokedAt: { $lt: cutoff } }],
          }),
        );
        out.tenants++;
      } catch (e) {
        logError("assistant connector purge failed for a tenant", {
          tenant: tenantID,
          error: e instanceof Error ? e.message : "unknown",
        });
      }
    }
    return out;
  },
);

/** Cron target (no parameters). */
export const purgeConnectorGrantsDaily = api(
  { expose: false, method: "POST", path: "/internal/assistant/connectors/purge-daily" },
  async (): Promise<{ tenants: number; grants: number }> => purgeConnectorGrants({}),
);
