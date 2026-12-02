/**
 * @file The origins a registered OAuth client answers from (ACA-2895).
 *
 * A client's id is issued by this server (Dynamic Client Registration, `oac_…`) or is the https
 * address of its own metadata document; the app never names it. A misbehaving app can still
 * register again and get a fresh id, so an operator's block covers the registered client AND the
 * places it returns people to: its redirect URIs' origins and, for a metadata document client, the
 * document's origin. A new registration from the same origin is then refused by the same block.
 *
 * Pure: no database, no clock, no network. The assistant's block list stores what this answers
 * (services/academorix/assistant/src/modules/ai_consent/functions/policy/client-blocks.ts) and matches it on every MCP message.
 *
 *   https://host[:port]   an https redirect URI or metadata document (lower case, default port
 *                         dropped)
 *   com.example.app:      a native app's private-use scheme (RFC 8252 §7.1): the scheme names the app
 *
 * A loopback redirect (`http://127.0.0.1:…`, `http://localhost…`, `http://[::1]…`, RFC 8252 §7.3)
 * names no app: every desktop client uses one, so it is never an origin (a block on it would block
 * them all). A client that registers only loopback redirects is covered by its id alone; the threat
 * model records that residual (apps/academorix/docs/src/internal/security/threat-model-ai-surface.md, EX).
 */

import { redirectUriRegistrable } from "../../../../../../../academorix/assistant/src/modules/ai_consent/functions/security/deputy-rules";
import { metadataDocumentUrl, type OAuthClient } from "./rules";

/** At most this many origins are kept per client (a registration holds at most 10 redirect URIs). */
export const MAX_CLIENT_ORIGINS = 11;

/** The longest origin kept: longer is not an origin this server ever registered. */
const MAX_ORIGIN_LENGTH = 300;

const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * The origin one registered address answers from, or null when it names no app (loopback) or is
 * not an address this server registers at all.
 *
 * @param uri - A registered redirect URI or a metadata document address.
 * @returns `https://host[:port]`, `com.example.app:`, or null.
 */
export function originOfAddress(uri: string): string | null {
  if (!redirectUriRegistrable(uri)) return null;
  const u = new URL(uri);
  if (u.protocol === "http:") return null;
  if (LOOPBACK_HOSTS.has(u.hostname)) return null;
  const origin = u.protocol === "https:" ? `https://${u.host}`.toLowerCase() : u.protocol;
  return origin.length <= MAX_ORIGIN_LENGTH ? origin : null;
}

/**
 * Whether a value is an origin as {@link clientOrigins} writes it (used to refuse anything else
 * where origins arrive from another service).
 *
 * @param v - Any value.
 * @returns True for `https://host[:port]` (lower case, no path) or a reverse-domain scheme.
 */
export function isClientOrigin(v: unknown): v is string {
  if (typeof v !== "string" || v.length < 2 || v.length > MAX_ORIGIN_LENGTH) return false;
  if (v !== v.toLowerCase()) return false;
  if (v.startsWith("https://")) return originOfAddress(`${v}/`) === v;
  return /^[a-z](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+:$/.test(v);
}

/**
 * Every origin a registered client answers from: its redirect URIs' and, for a metadata document
 * client, the document's own. Sorted, without repeats, loopback left out, at most
 * {@link MAX_CLIENT_ORIGINS}. `client_uri` is never counted: the client states it and nothing ever
 * returns a person there, so it proves nothing about who the app is.
 *
 * @param client - The stored registration.
 * @returns The origins, possibly empty (a loopback-only desktop client).
 */
export function clientOrigins(client: Pick<OAuthClient, "id" | "kind" | "redirectUris">): string[] {
  const found = new Set<string>();
  if (client.kind === "metadata_document") {
    const doc = metadataDocumentUrl(client.id);
    const o = doc ? originOfAddress(doc) : null;
    if (o) found.add(o);
  }
  for (const r of client.redirectUris) {
    const o = originOfAddress(r);
    if (o) found.add(o);
  }
  return [...found].sort().slice(0, MAX_CLIENT_ORIGINS);
}
