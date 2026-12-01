import { createHash, randomBytes } from "node:crypto";

import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import {
  AI_CONNECTOR_GRANT_DAYS,
  AI_CONNECTOR_LEGACY_SCOPES,
  areaScopeOf,
  cleanConnectorClientName,
  CONNECTOR_CLIENT_ID,
  connectorGrantKind,
  connectorScopesInEffect,
  isAiConnectorCatalogue,
  isAiConnectorScope,
  offeredAreaScopes,
  RETENTION_WINDOWS,
  storedGrantInEffect,
  validateConnectorScopes,
  type AiConnectorAreaScope,
  type AiConnectorCatalogue,
  type AiConnectorNow,
  type AiConnectorScope,
  type AiConnectorScopesInEffect,
  type AiConnectorSide,
} from "@academorix/domain";
import type { InferEntity } from "@mikro-orm/core";
import { api, type Header, type Query } from "encore.dev/api";
import { error as logError } from "encore.dev/log";
import { ai, config, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { tenantCaller } from "#lib/authz";
import { guard, coded } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { envConfig } from "../../../../../../platform/service-kit/env-config";
import { oauthDiscoveryOn } from "../../../../../../id/identity/src/modules/identity/actions/oauth/config";
import { profileOf } from "../../chat/functions/profile.function";
import { recordAudit } from "../../assistant/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  CONNECTORS_FAMILY_FLAG,
  CONNECTORS_STAFF_FLAG,
  connectorFlagOn,
  connectorLayers,
  connectorNowFor,
  connectorScopesFor,
} from "../../ai_consent/functions/connectors/layers";
import {
  mayManageGrants,
  mayMintPastedToken,
  PASTED_TOKEN_RETIRED,
} from "../../ai_consent/functions/connectors/retirement";
import { AssistantConnectorGrantRow } from "../../../database/entities/entities";
import { callerIsMinorAthlete } from "../../ai_consent/functions/minors.function";
import { getOrm } from "../../../database/orm";
import { assertPolicyConnect, policyConnectRefusal } from "../../ai_consent/functions/policy/store";
import { retentionWindowDays } from "../../data_lifecycle/services/retention-window.service";
import { aiRoleExcluded } from "../../ai_consent/functions/role-rule.function";
import { grantAcademyMatches } from "../../ai_consent/functions/security/deputy-rules";

/*
 * Outside assistants: consent before a person connects their own AI assistant (Claude, ChatGPT,
 * Cursor, Codex) to Academorix. Connector grants v2 (ACA-2716): every role, the area scopes of
 * @academorix/domain `ai-connector-scopes.ts`, one academy per grant.
 *
 *   GET    /assistant/connectors/consent?client=&name=&catalogue=   the consent screen: what the
 *                                                        app may be allowed, for the session academy
 *                                                        (also what the OAuth consent screen offers)
 *   POST   /assistant/connectors/grants                  Allow: a scoped grant for 90 days and a
 *                                                        connector token (shown once, stored hashed);
 *                                                        refused where the pasted token is retired
 *   GET    /assistant/connectors/grants                  Connected apps: the caller's live grants in
 *                                                        this academy, each with what is in force now
 *   DELETE /assistant/connectors/grants/:id              Revoke (the caller's own grant only)
 *   GET    /internal/assistant/connectors/scopes         the area scopes in force for the caller now
 *                                                        (identity's OAuth server narrows each use)
 *
 * Two catalogues:
 *   legacy  billing.read and bookings.with_confirmation, a guardian's billing MCP connector (the
 *           pasted token). Behind `ai.connectors.consent` (on in staging and production, off in
 *           development; off = these endpoints answer not_found and the MCP server behaves exactly
 *           as before). Grants guardians already gave migrate unchanged.
 *   area    family.read … help.read: what the OAuth consent screen offers (identity/oauth asks here)
 *           and what a new grant may hold. Family scopes come through `ai.connectors.consent`;
 *           staff scopes through `ai.connectors.staff` (the flag AND the owner's academy switch,
 *           connectors/staff-switch.ts), so a grant holding one is a `staff` grant.
 *
 * The pasted token is retired where OAuth is on for the academy (ACA-2726,
 * connectors/retirement.ts): no new token is minted for either catalogue (the app's sheet is the
 * OAuth consent screen), a token minted before keeps working through its live grant until it
 * expires or is revoked, and then the session endpoint (mcp/legacy.ts) refuses every message there.
 * Off (production today), nothing changes. List and revoke stay open where the pasted token is
 * retired even with every connector flag off: a kept token still works there through its live
 * grant, so the person can always see and revoke it.
 *
 * Effective access is the overlap of four layers, decided here on every use and never by a client
 * (connectors/layers.ts): the academy's ceiling, the person's role and grants, their AI
 * permissions, and the grant's scopes. Paying, refunds, permissions, exports, mass messages and
 * deletes are never scopes. Every grant, use and revoke is audited (ids, the app's name, scopes,
 * kind; never a token). The grant lives in the caller's session academy (never a request field;
 * the person picks the academy by switching it on the consent screen) and is theirs alone: anyone
 * else, in this academy or another, gets not_found.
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
  /** What the person allowed (a guardian's earlier grant keeps its v1 scopes). */
  scopes: AiConnectorScope[];
  /** family (`ai.connectors.consent`) or staff (`ai.connectors.staff`). */
  kind: AiConnectorSide;
  /** What is in force now: the overlap of the four layers, decided by the server on this read. */
  scopesInEffect: AiConnectorAreaScope[];
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
}

/** The academy a grant is for: always the session's. */
export interface ConnectorAcademyWire {
  id: string;
  name: string;
}

export interface ConnectorConsentWire {
  clientId: string;
  clientName: string;
  /** Which catalogue the scopes come from. */
  catalogue: AiConnectorCatalogue;
  /** What the app may be allowed now (the person picks; at least one). Empty = nothing to offer. */
  scopes: AiConnectorScope[];
  /** The academy the grant would be for (the session's; switch academy to choose another). */
  academy: ConnectorAcademyWire;
  /** The grant lasts this many days. */
  expiresInDays: number;
  /** A live grant for this app already exists in this academy (Allow replaces it). */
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

type GrantRow = InferEntity<typeof AssistantConnectorGrantRow>;

/** The stored scopes that are still known (a scope dropped from the catalogue is never in force). */
const storedScopes = (r: Pick<GrantRow, "scopes">): AiConnectorScope[] =>
  r.scopes.filter(isAiConnectorScope);

const kindOf = (r: Pick<GrantRow, "kind">): AiConnectorSide =>
  r.kind === "staff" ? "staff" : "family";

/** A stored grant's area scopes in force now (layer 4 within layers 1 to 3, `storedGrantInEffect`). */
export const inForce = (
  r: Pick<GrantRow, "scopes" | "kind">,
  now: AiConnectorNow,
): AiConnectorAreaScope[] => storedGrantInEffect({ scopes: storedScopes(r), kind: kindOf(r) }, now);

const wire = (r: GrantRow, now: AiConnectorNow): ConnectorGrantWire => ({
  id: r.id,
  clientId: r.clientId,
  clientName: r.clientName,
  scopes: storedScopes(r),
  kind: kindOf(r),
  scopesInEffect: inForce(r, now),
  createdAt: r.createdAt.toISOString(),
  expiresAt: r.expiresAt.toISOString(),
  lastUsedAt: r.lastUsedAt ? r.lastUsedAt.toISOString() : null,
});

/** Whether `ai.connectors.consent` (the family side, and the billing MCP's consent) is on. */
export async function connectorsOn(a: AuthData): Promise<boolean> {
  return (await config.capabilityFlag({ key: CONNECTORS_FAMILY_FLAG }, { authData: a })).on;
}

/** Identity's per-academy OAuth flag (services/id/identity/src/modules/identity/actions/oauth/standing.ts `OAUTH_FLAG`). */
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

/** Whether either side's flag is on for this caller's academy. */
async function anySideOn(a: AuthData): Promise<boolean> {
  const [family, staff] = await Promise.all([
    connectorFlagOn(a, CONNECTORS_FAMILY_FLAG),
    connectorFlagOn(a, CONNECTORS_STAFF_FLAG),
  ]);
  return family || staff;
}

/**
 * not_found while the catalogue's flags are off, or AI is not for this member at all. The legacy
 * catalogue needs `ai.connectors.consent`; the area catalogue either side's flag.
 */
async function assertOpen(a: AuthData, catalogue: AiConnectorCatalogue = "legacy"): Promise<void> {
  const open = catalogue === "area" ? await anySideOn(a) : await connectorsOn(a);
  if (!open || aiRoleExcluded(a.grants) || (await callerIsMinorAthlete()))
    throw coded.notFound("assistant_not_found", "not found");
}

/**
 * Connected apps' list and revoke: open wherever a grant can still work, either side's flag on OR
 * the pasted token retired (`mayManageGrants`). With OAuth on and every flag off an old token
 * still reaches the tools through its live grant (mcp/legacy.ts), so the person must still see and
 * revoke it. The role and minor checks stay; consent and minting stay behind `assertOpen`.
 */
async function assertManageOpen(a: AuthData): Promise<void> {
  if (aiRoleExcluded(a.grants) || (await callerIsMinorAthlete()))
    throw coded.notFound("assistant_not_found", "not found");
  const [consentOn, retired] = await Promise.all([anySideOn(a), pastedTokenRetired(a)]);
  if (!mayManageGrants({ consentOn, retired }))
    throw coded.notFound("assistant_not_found", "not found");
}

/** The catalogue a request names (default: legacy, today's screens). */
function catalogueOf(v: string | undefined): AiConnectorCatalogue {
  if (v === undefined || v === "") return "legacy";
  if (!isAiConnectorCatalogue(v))
    throw coded.invalidArgument("assistant_connector_invalid_input", "catalogue is legacy | area");
  return v;
}

/** The scopes one catalogue offers this person now. */
function offeredScopes(
  catalogue: AiConnectorCatalogue,
  inEffect: AiConnectorScopesInEffect,
): AiConnectorScope[] {
  if (catalogue === "area") return offeredAreaScopes(inEffect);
  // v1: the billing scopes, each only while its area comes through the family side.
  return AI_CONNECTOR_LEGACY_SCOPES.filter((s) => {
    const area = areaScopeOf(s);
    return area !== null && (inEffect.get(area) ?? []).includes("family");
  });
}

/** The session academy's id and name. */
async function academyOf(a: Caller): Promise<ConnectorAcademyWire> {
  const name = await tenancy
    .context({ authData: a })
    .then((c) => c.tenant.name)
    .catch(() => "");
  return { id: a.tenantID, name };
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
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/assistant/connectors/consent",
  },
  async (req: {
    client: Query<"client">;
    name?: Query<"name">;
    catalogue?: Query<"catalogue">;
  }): Promise<ConnectorConsentWire> =>
    guard(async () => {
      const a: Caller = tenantCaller();
      const catalogue = catalogueOf(req.catalogue);
      await assertOpen(a, catalogue);
      // ACA-2744: the academy's AI policy, read now: MCP on and a role of the caller may connect.
      // The OAuth consent asks this too (identity's offeredScopes), so no grant is made against it.
      await assertPolicyConnect(a, "mcp");
      const c = client(req.client, req.name);
      const [connected, inEffect, academy] = await Promise.all([
        withTenant(await getOrm(), { tenantID: a.tenantID }, (em) =>
          em.count(AssistantConnectorGrantRow, {
            userId: a.userID,
            clientId: c.clientId,
            ...live(new Date()),
          }),
        ),
        connectorScopesFor(a),
        academyOf(a),
      ]);
      return {
        ...c,
        catalogue,
        scopes: offeredScopes(catalogue, inEffect),
        academy,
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
  /** legacy (default: a guardian's billing scopes) or area (the v2 area scopes). */
  catalogue?: string;
}

/**
 * The kind of grant the chosen scopes make for this caller now, or the refusal: a scope outside
 * what is in force for them (never offered) is permission_denied; a staff scope while the staff
 * switch is off says so.
 */
async function grantKindFor(
  a: Caller,
  catalogue: AiConnectorCatalogue,
  scopes: readonly AiConnectorScope[],
): Promise<AiConnectorSide> {
  const layers = await connectorLayers(a);
  const inEffect = connectorScopesInEffect(layers);
  const areas = scopes.map(areaScopeOf).filter((s) => s !== null);
  const offered = new Set<string>(offeredScopes(catalogue, inEffect));
  const kind = scopes.every((s) => offered.has(s)) ? connectorGrantKind(areas, inEffect) : null;
  if (kind) return kind;
  const withStaffOn = connectorScopesInEffect({
    ...layers,
    switches: { ...layers.switches, staff: true },
  });
  if (layers.switches.ai && !layers.switches.staff && connectorGrantKind(areas, withStaffOn))
    throw coded.failedPrecondition(
      "assistant_connectors_staff_off",
      "Your academy's owner has not turned on outside assistants for staff",
    );
  throw coded.permissionDenied(
    "assistant_connector_scope_not_offered",
    "You can't allow that here",
  );
}

export const createConnectorGrant = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/assistant/connectors/grants",
    sensitive: true,
  },
  async (req: CreateGrantRequest): Promise<ConnectorGrantCreated> =>
    guard(async () => {
      const a: Caller = tenantCaller();
      const catalogue = catalogueOf(req.catalogue);
      await assertOpen(a, catalogue);
      // ACA-2726: where OAuth is on, the assistant connects with OAuth; no pasted token any more,
      // whichever catalogue is asked for (no row, no audit).
      if (!mayMintPastedToken({ retired: await pastedTokenRetired(a) }))
        throw coded.failedPrecondition(
          PASTED_TOKEN_RETIRED,
          "Outside assistants now connect without a code: add Academorix in the assistant and approve it in the app.",
        );
      const bad = validateConnectorScopes(req.scopes, catalogue);
      if (bad) throw coded.invalidArgument("assistant_connector_invalid_input", bad);
      // DPIA C11: outside assistants are Academorix AI; the academy's switch must be on.
      const on = await ai.availability();
      if (!on.on)
        throw coded.failedPrecondition(
          "assistant_ai_unavailable",
          on.message ?? "Academorix AI is turned off",
        );
      const scopes = req.scopes.filter(isAiConnectorScope);
      // The billing tools (v1) are a family's: only a guardian connects an assistant to them.
      if (catalogue === "legacy" && !profileOf(a).family)
        throw coded.permissionDenied(
          "assistant_only_family_member_can_connect_outside_assistant",
          "only a family member can connect an outside assistant",
        );
      // Layers 1 to 3, read now: every chosen scope must be in force for this person.
      const kind = await grantKindFor(a, catalogue, scopes);
      // ACA-2744: the academy's AI policy, read now: MCP on and one of the caller's roles may connect.
      await assertPolicyConnect(a, "mcp");
      const c = client(req.clientId, req.clientName);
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
                kind,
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
              { field: "kind", after: kind, class: "internal" },
              { field: "expiresAt", after: row.expiresAt.toISOString(), class: "internal" },
              ...(replaced ? [{ field: "replaced", after: replaced, class: "internal" }] : []),
            ],
            idempotencyKey: req.idempotencyKey,
          });
          minted = token;
          return { grant: wire(row, await connectorNowFor(a)) };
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
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/assistant/connectors/grants",
  },
  async (): Promise<{ grants: ConnectorGrantWire[] }> =>
    guard(async () => {
      const a: Caller = tenantCaller();
      await assertManageOpen(a);
      const [rows, now] = await Promise.all([
        withTenant(await getOrm(), { tenantID: a.tenantID }, (em) =>
          em.find(
            AssistantConnectorGrantRow,
            { userId: a.userID, ...live(new Date()) },
            { orderBy: { createdAt: "desc" } },
          ),
        ),
        connectorNowFor(a),
      ]);
      return { grants: rows.map((r) => wire(r, now)) };
    }),
);

export const revokeConnectorGrant = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "DELETE",
    path: "/assistant/connectors/grants/:id",
  },
  async (req: { id: string }): Promise<{ grant: ConnectorGrantWire }> =>
    guard(async () => {
      const a: Caller = tenantCaller();
      await assertManageOpen(a);
      const now = new Date();
      const out = await withTenant(await getOrm(), { tenantID: a.tenantID }, async (em) => {
        // The caller's own grant only: another member's (or another academy's) is not_found.
        const r = await em.findOne(AssistantConnectorGrantRow, { id: req.id, userId: a.userID });
        if (!r || !grantAcademyMatches(r, a.tenantID)) return null;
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
      return { grant: wire(out.r, await connectorNowFor(a)) };
    }),
);

// --- the MCP server's side ----------------------------------------------------------------------

export interface LiveConnectorGrant {
  id: string;
  /** The app's client id (the operator's block list and the client's allowance, ACA-2746). */
  clientId: string;
  clientName: string;
  kind: AiConnectorSide;
  /** The area scopes in force for this use: the grant's scopes within the four layers, read now. */
  scopes: AiConnectorAreaScope[];
}

/**
 * The caller's live, unexpired, unrevoked grant for this connector token, or null. The tenant is
 * the session's; the token must be the caller's own (a token of another member finds nothing).
 * Its scopes are what is in force now (layers 1 to 3 read on this use, then the grant's own).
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
  // One academy per grant (threat model CD, TI): RLS already holds it; this says so in code.
  if (!r || !grantAcademyMatches(r, a.tenantID)) return null;
  return {
    id: r.id,
    clientId: r.clientId,
    clientName: r.clientName,
    kind: kindOf(r),
    scopes: inForce(r, await connectorNowFor(a)),
  };
}

/**
 * Internal: the area scopes in force for the caller now (layers 1 to 3, either side). identity's
 * OAuth server asks it on every introspection, so an OAuth grant's scopes are narrowed by the same
 * layers as a connector grant's. The caller is the grant's member in the grant's academy (identity
 * builds that AuthData itself, never from a client).
 */
export const connectorScopesNow = api(
  { expose: false, auth: true, method: "GET", path: "/internal/assistant/connectors/scopes" },
  async (): Promise<{ scopes: AiConnectorAreaScope[] }> =>
    guard(async () => {
      const a: Caller = tenantCaller();
      // ACA-2744: with MCP off in the academy's AI policy, or no role of the member that may
      // connect, nothing is in force (every introspection asks; each MCP message is refused too).
      if (await policyConnectRefusal(a, "mcp")) return { scopes: [] };
      return { scopes: offeredAreaScopes(await connectorScopesFor(a)) };
    }),
);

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
    changes: [
      { field: "tool", after: tool, class: "internal" },
      { field: "kind", after: grant.kind, class: "internal" },
    ],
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
    // guard-queries: global known_tenants lists every academy (ids only); each academy is then read inside withTenant.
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
