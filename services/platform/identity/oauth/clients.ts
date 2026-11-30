import { lookup } from "node:dns";
import { request } from "node:https";
import type { LookupAddress, LookupOptions } from "node:dns";

import {
  CLIENT_METADATA_TTL_MS,
  MAX_CLIENT_METADATA_BYTES,
  clientMetadataFrom,
  isInternalAddress,
  metadataDocumentUrl,
  oauthError,
  tokenHash,
  type OAuthClient,
  type OAuthError,
} from "./rules";
import { getClient, insertDynamicClient, randomSecret, upsertMetadataClient } from "./store";

/*
 * Who a client is (ACA-2714): a Client ID Metadata Document (the client's id is an https address
 * that serves its own metadata) or a Dynamic Client Registration (RFC 7591). Either way the
 * redirect URIs are exact and stored; nothing the client sends later can add one.
 *
 * Fetching a metadata document is the one outbound call the server makes on a client's word, so
 * it is fenced (DPIA R2, "refuses internal addresses"): https only, the address checked by
 * `metadataDocumentUrl`, every address the name resolves to checked by `isInternalAddress` inside
 * the connection's own lookup (so a name that changes its answer between a check and the connect
 * can't reach an internal host), no redirects, 5 seconds, at most 16 KB. A document is fetched again
 * after a day; until then the stored copy answers.
 */

const FETCH_TIMEOUT_MS = 5_000;

/** The connection's own name lookup: refuses the connect when any answer is an internal address. */
function guardedLookup(
  hostname: string,
  options: LookupOptions,
  callback: (
    err: NodeJS.ErrnoException | null,
    address: string | LookupAddress[],
    family?: number,
  ) => void,
): void {
  lookup(hostname, { all: true }, (err, addresses) => {
    if (err) return callback(err, []);
    if (addresses.length === 0 || addresses.some((a) => isInternalAddress(a.address)))
      return callback(Object.assign(new Error("refused address"), { code: "EREFUSED" }), []);
    if (options.all === true) return callback(null, addresses);
    const first = addresses[0];
    if (!first) return callback(Object.assign(new Error("no address"), { code: "ENOTFOUND" }), []);
    callback(null, first.address, first.family);
  });
}

/** GETs a metadata document through the fence. Resolves to the parsed JSON, or null for any failure. */
export function fetchMetadataDocument(url: string): Promise<unknown> {
  return new Promise((resolve) => {
    if (!metadataDocumentUrl(url)) return resolve(null);
    const req = request(
      url,
      {
        method: "GET",
        headers: { accept: "application/json", "user-agent": "Academorix-OAuth/1" },
        lookup: guardedLookup,
        timeout: FETCH_TIMEOUT_MS,
      },
      (res) => {
        const type = String(res.headers["content-type"] ?? "");
        if (res.statusCode !== 200 || !/^application\/(?:[\w.+-]*\+)?json\b/i.test(type)) {
          res.resume();
          return resolve(null);
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (c: Buffer) => {
          size += c.length;
          if (size > MAX_CLIENT_METADATA_BYTES) {
            req.destroy();
            return resolve(null);
          }
          chunks.push(c);
        });
        res.on("end", () => {
          try {
            const v: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
            resolve(v);
          } catch {
            resolve(null);
          }
        });
        res.on("error", () => resolve(null));
      },
    );
    req.on("timeout", () => {
      req.destroy();
      resolve(null);
    });
    req.on("error", () => resolve(null));
    req.end();
  });
}

/** The parts of the client lookup tests stand in for (no network under `encore test`). */
export const clientDeps = {
  fetchMetadataDocument,
};

export type ClientLookup =
  | { ok: true; client: OAuthClient }
  | { ok: false; reason: "unknown_client" | "client_unreachable" | "invalid_metadata" };

/**
 * The client a `client_id` names: a stored registration, or a metadata document (fetched when
 * new or older than a day). A document that can no longer be fetched or no longer validates is
 * not used, however recent the stored copy: its owner may have changed its redirects on purpose.
 */
export async function resolveClient(clientId: string, now: Date): Promise<ClientLookup> {
  const url = metadataDocumentUrl(clientId);
  const stored = await getClient(clientId);
  if (!url) {
    return stored && stored.kind === "dynamic"
      ? { ok: true, client: stored }
      : { ok: false, reason: "unknown_client" };
  }
  if (
    stored &&
    stored.kind === "metadata_document" &&
    stored.metadataFetchedAt &&
    now.getTime() - stored.metadataFetchedAt.getTime() < CLIENT_METADATA_TTL_MS
  )
    return { ok: true, client: stored };
  const doc = await clientDeps.fetchMetadataDocument(url);
  if (doc === null) return { ok: false, reason: "client_unreachable" };
  const meta = clientMetadataFrom(doc, { kind: "metadata_document", documentUrl: url });
  if (!meta.ok) return { ok: false, reason: "invalid_metadata" };
  await upsertMetadataClient(url, meta.metadata, now);
  const fresh = await getClient(url);
  return fresh ? { ok: true, client: fresh } : { ok: false, reason: "unknown_client" };
}

/** What `POST /oauth/register` answers (RFC 7591 §3.2.1, §3.2.2). */
export type RegistrationAnswer =
  | { status: 201; body: Record<string, unknown> }
  | { status: 400; body: OAuthError };

/**
 * A Dynamic Client Registration. The client secret (only for `client_secret_basic` /
 * `client_secret_post`) is returned once and stored as its hash; it does not expire on its own.
 */
export async function registerClient(input: unknown, now: Date): Promise<RegistrationAnswer> {
  const meta = clientMetadataFrom(input, { kind: "dynamic" });
  if (!meta.ok) return { status: 400, body: meta.error };
  const m = meta.metadata;
  const secret = m.authMethod === "none" ? null : randomSecret("oacs");
  const id = await insertDynamicClient(m, secret === null ? null : tokenHash(secret));
  return {
    status: 201,
    body: {
      client_id: id,
      ...(secret !== null ? { client_secret: secret, client_secret_expires_at: 0 } : {}),
      client_id_issued_at: Math.floor(now.getTime() / 1000),
      client_name: m.name,
      redirect_uris: m.redirectUris,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: m.authMethod,
      ...(m.clientUri ? { client_uri: m.clientUri } : {}),
    },
  };
}

/** The error a failed client lookup answers on the token and revocation endpoints. */
export const unknownClient = (): OAuthError =>
  oauthError("invalid_client", "client authentication failed");
