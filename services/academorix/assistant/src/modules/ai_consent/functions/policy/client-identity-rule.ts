/**
 * @file Which outside assistant app is asking, and whether the operator's block list covers it
 * (ACA-2895; threat EX in apps/academorix/docs/src/internal/security/threat-model-ai-surface.md).
 *
 * The app's identity is never what the app says about itself. It is one of:
 *
 *   registered  an OAuth client: the id identity's authorization server issued at registration
 *               (`oac_…`) or the https address of its metadata document, read from the grant behind
 *               the access token, with the origins identity read from that registration
 *               (`clientOrigins`: redirect origins, the metadata document's origin)
 *   named       a pasted-token connector grant (before ACA-2726 retired it): the id the person typed
 *               at connect. Nothing proves it, so it never reaches across academies: its allowance
 *               is counted inside the caller's academy, and only an exact id block covers it.
 *
 * Nothing in an MCP message (a header, a parameter, `_meta`) ever names or changes the client:
 * {@link mcpAiClient} reads the credential the endpoint resolved and nothing else.
 *
 * A block covers the registered client AND its origins: an app that registers again (a fresh id)
 * from an origin a block holds is refused the same way. Pure: the block rows are read by the caller
 * (`limits.ts`), the tenant comes from the caller's AuthData.
 */

import type { AuditInput } from "../../../../../../../platform/service-kit/audit";
import {
  isClientOrigin,
  MAX_CLIENT_ORIGINS,
} from "../../../../../../../id/identity/src/modules/identity/actions/oauth/client-origins";
import { normaliseAiClientId } from "./limits-rule";

/** One outside assistant app as the server knows it (never as the app names itself). */
export interface AiClientIdentity {
  /** The client id, normalised (`normaliseAiClientId`). */
  clientId: string;
  /** True for an id this server's OAuth registration issued; false for a pasted-token connector's. */
  registered: boolean;
  /** The registration's origins (sorted, unique); always empty for a named client. */
  origins: readonly string[];
}

/** One row of the operator's block list as the rule reads it. */
export interface AiClientBlockEntry {
  /** The blocked client id, normalised. */
  clientId: string;
  /** The origins the blocked client answered from when it was blocked. */
  origins: readonly string[];
}

/** How a block covers a client: its own id, or one of its registration's origins. */
export type AiClientBlockMatch = "client" | "origin";

/** Why a client is refused: a block on its id or origin, an id no list holds, or an unread list. */
export type AiClientRefusal = AiClientBlockMatch | "invalid" | "unreadable";

/** A client in play, none (`null`: no app, the person's own session), or a credential no list could hold. */
export type AiClientRef = AiClientIdentity | "invalid" | null;

/**
 * The origins kept from another service's answer: only well-formed ones, sorted, unique, capped.
 *
 * @param raw - What identity answered (or a stored array).
 * @returns The clean origins.
 */
export function cleanClientOrigins(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter(isClientOrigin))].sort().slice(0, MAX_CLIENT_ORIGINS);
}

/**
 * A registered OAuth client, from what identity's introspection or client facts answered.
 *
 * @param clientId - The id the grant names (issued by identity, never sent by the app).
 * @param origins - The registration's origins.
 * @returns The identity, or `"invalid"` when the id is not one a list could hold (refused).
 */
export function registeredAiClient(
  clientId: unknown,
  origins: unknown,
): AiClientIdentity | "invalid" {
  const id = normaliseAiClientId(typeof clientId === "string" ? clientId : null);
  if (id === null) return "invalid";
  return { clientId: id, registered: true, origins: cleanClientOrigins(origins) };
}

/**
 * A pasted-token connector's client: the id the person typed at connect (unproven).
 *
 * @param clientId - The connector grant's stored id.
 * @returns The identity, or `"invalid"` when the id is not one a list could hold (refused).
 */
export function namedAiClient(clientId: unknown): AiClientIdentity | "invalid" {
  const id = normaliseAiClientId(typeof clientId === "string" ? clientId : null);
  if (id === null) return "invalid";
  return { clientId: id, registered: false, origins: [] };
}

/**
 * The app behind one MCP message, from the credential alone: the connector grant the token
 * resolved to, else the OAuth grant identity introspected. The message itself is never read, so a
 * client that sends its own id (or another app's) changes nothing.
 *
 * @param credential - What the endpoint resolved from the token.
 * @returns The client, none, or `"invalid"`.
 */
export function mcpAiClient(credential: {
  connectorGrant?: { clientId: string } | null;
  oauth?: { clientId: string; clientOrigins?: readonly string[] | null } | null;
}): AiClientRef {
  if (credential.connectorGrant) return namedAiClient(credential.connectorGrant.clientId);
  if (credential.oauth)
    return registeredAiClient(credential.oauth.clientId, credential.oauth.clientOrigins ?? []);
  return null;
}

/**
 * Whether the block list covers this client: a block on its own id, or (a registered client) a block
 * holding one of its origins, which a new registration from the same place shares.
 *
 * @param client - The client asking.
 * @param blocks - The block rows (any superset of the ones that could match).
 * @returns How it is covered, or null.
 */
export function aiClientBlockMatch(
  client: AiClientIdentity,
  blocks: readonly AiClientBlockEntry[],
): AiClientBlockMatch | null {
  if (blocks.some((b) => normaliseAiClientId(b.clientId) === client.clientId)) return "client";
  if (!client.registered || client.origins.length === 0) return null;
  const mine = new Set(client.origins);
  return blocks.some((b) => b.origins.some((o) => mine.has(o))) ? "origin" : null;
}

/**
 * What the client's allowance is counted under: a registered client across academies (one app, one
 * platform quota); a named client inside the caller's academy, so members of another academy who
 * type the same name never spend this academy's allowance for it.
 *
 * @param client - The client asking.
 * @param tenantID - The caller's academy, from AuthData.
 * @returns The counter id's parts (hashed by the caller).
 */
export function aiClientCounterParts(client: AiClientIdentity, tenantID: string): string[] {
  return client.registered
    ? ["client", client.clientId]
    : ["client", "named", tenantID, client.clientId];
}

/**
 * The audit line for a blocked app that tried again (`assistant.ai_client_refused`): ids and counts
 * only. The grant id (else the client id) is the target; the changes are the client id, how the
 * block matched, where, and how many origins the client has. Never an origin, a name or a reason.
 *
 * @param scopePath - The caller's scope root (from AuthData).
 * @param input - The client (null when its id was invalid), the refusal, where and the grant.
 * @returns The audit input for the caller's academy.
 */
export function aiClientRefusedAudit(
  scopePath: string,
  input: {
    client: AiClientIdentity | null;
    refusal: AiClientRefusal;
    surface: "mcp" | "consent";
    grantId: string | null;
  },
): AuditInput {
  const id = (input.grantId ?? input.client?.clientId ?? "unknown").slice(0, 120);
  return {
    action: "assistant.ai_client_refused",
    scopePath,
    target: { type: "oauth_grant", id, label: id },
    changes: [
      { field: "clientId", after: (input.client?.clientId ?? "").slice(0, 200), class: "internal" },
      { field: "match", after: input.refusal, class: "internal" },
      { field: "surface", after: input.surface, class: "internal" },
      { field: "origins", after: input.client?.origins.length ?? 0, class: "internal" },
    ],
  };
}
