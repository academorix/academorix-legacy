/*
 * The Shopify Admin API, as little of it as this app needs. The app asks for NO access scopes, so
 * every call here works with the token Shopify gives in exchange for the page's session token
 * ("token exchange", for apps with Shopify managed installation):
 *   - the app's own installation record and the metafield on it (app-owned data needs no scope),
 *   - the shop's public address,
 *   - this app's own app/uninstalled webhook subscription (an app's own topics need no scope).
 * Nothing is stored here: a token is exchanged per request and dropped with it.
 */
import { parseStored, type Fetch, type StoredConnection } from "./connect.ts";

export const API_VERSION = "2025-10";
/** The app installation's metafield the theme blocks read: app.metafields.academorix.connection. */
export const METAFIELD = { namespace: "academorix", key: "connection" } as const;

export type ShopifyProblem = "token_exchange" | "network" | "graphql" | "user_errors";

export class ShopifyError extends Error {
  readonly code: ShopifyProblem;
  constructor(code: ShopifyProblem, message: string) {
    super(message);
    this.name = "ShopifyError";
    this.code = code;
  }
}

export interface AdminSession {
  /** The shop's myshopify.com host. */
  shop: string;
  accessToken: string;
}

/** Swap the page's session token for an Admin API token (online, not stored). */
export async function exchangeToken(
  f: Fetch,
  o: { shop: string; apiKey: string; apiSecret: string; sessionToken: string },
): Promise<AdminSession> {
  let res: Response;
  try {
    res = await f(`https://${o.shop}/admin/oauth/access_token`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        client_id: o.apiKey,
        client_secret: o.apiSecret,
        grant_type: "urn:ietf:params:oauth:grant-type:token-exchange",
        subject_token: o.sessionToken,
        subject_token_type: "urn:ietf:params:oauth:token-type:id_token",
        requested_token_type: "urn:shopify:params:oauth:token-type:online-access-token",
      }),
    });
  } catch {
    throw new ShopifyError("network", "Shopify could not be reached");
  }
  if (!res.ok) throw new ShopifyError("token_exchange", `token exchange answered ${res.status}`);
  const body = (await res.json().catch(() => null)) as { access_token?: unknown } | null;
  if (!body || typeof body.access_token !== "string" || !body.access_token)
    throw new ShopifyError("token_exchange", "token exchange gave no token");
  return { shop: o.shop, accessToken: body.access_token };
}

type Json = Record<string, unknown>;

/** One GraphQL call; a transport or top-level error throws, `userErrors` are the caller's to read. */
export async function graphql(
  f: Fetch,
  s: AdminSession,
  query: string,
  variables: Json = {},
): Promise<Json> {
  let res: Response;
  try {
    res = await f(`https://${s.shop}/admin/api/${API_VERSION}/graphql.json`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-shopify-access-token": s.accessToken,
      },
      body: JSON.stringify({ query, variables }),
    });
  } catch {
    throw new ShopifyError("network", "Shopify could not be reached");
  }
  if (!res.ok) throw new ShopifyError("graphql", `Admin API answered ${res.status}`);
  const body = (await res.json().catch(() => null)) as { data?: Json; errors?: unknown } | null;
  if (!body || body.errors || !body.data)
    throw new ShopifyError("graphql", "Admin API answered with errors");
  return body.data;
}

const obj = (v: unknown): Json => (v && typeof v === "object" ? (v as Json) : {});

function throwUserErrors(payload: unknown) {
  const errors = obj(payload).userErrors;
  if (Array.isArray(errors) && errors.length) throw new ShopifyError("user_errors", "not accepted");
}

/** The installation's id and the connection stored on it (null when none or not ours). */
export async function readConnection(
  f: Fetch,
  s: AdminSession,
): Promise<{ installationId: string; connection: StoredConnection | null }> {
  const data = await graphql(
    f,
    s,
    `
      query ReadConnection($namespace: String!, $key: String!) {
        currentAppInstallation {
          id
          metafield(namespace: $namespace, key: $key) {
            value
          }
        }
      }
    `,
    METAFIELD,
  );
  const install = obj(data.currentAppInstallation);
  if (typeof install.id !== "string")
    throw new ShopifyError("graphql", "no app installation in the answer");
  return {
    installationId: install.id,
    connection: parseStored(obj(install.metafield).value),
  };
}

export async function writeConnection(
  f: Fetch,
  s: AdminSession,
  installationId: string,
  connection: StoredConnection,
): Promise<void> {
  const data = await graphql(
    f,
    s,
    `
      mutation SaveConnection($metafields: [MetafieldsSetInput!]!) {
        metafieldsSet(metafields: $metafields) {
          userErrors {
            field
            message
          }
        }
      }
    `,
    {
      metafields: [
        {
          ownerId: installationId,
          namespace: METAFIELD.namespace,
          key: METAFIELD.key,
          type: "json",
          value: JSON.stringify(connection),
        },
      ],
    },
  );
  throwUserErrors(data.metafieldsSet);
}

export async function clearConnection(
  f: Fetch,
  s: AdminSession,
  installationId: string,
): Promise<void> {
  const data = await graphql(
    f,
    s,
    `
      mutation ClearConnection($metafields: [MetafieldIdentifierInput!]!) {
        metafieldsDelete(metafields: $metafields) {
          userErrors {
            field
            message
          }
        }
      }
    `,
    {
      metafields: [{ ownerId: installationId, namespace: METAFIELD.namespace, key: METAFIELD.key }],
    },
  );
  throwUserErrors(data.metafieldsDelete);
}

/** The shop's public address (its primary domain), or null. Needs no scope; best effort. */
export async function primaryAddress(f: Fetch, s: AdminSession): Promise<string | null> {
  try {
    const data = await graphql(
      f,
      s,
      `
        query Primary {
          shop {
            primaryDomain {
              url
            }
          }
        }
      `,
    );
    const url = obj(obj(data.shop).primaryDomain).url;
    return typeof url === "string" ? url : null;
  } catch {
    return null;
  }
}

/**
 * Subscribe to this app's app/uninstalled topic at `callbackUrl`. The address carries the public
 * values `/sites/connect/left` needs (the app keeps no database to look them up later).
 */
export async function subscribeUninstalled(
  f: Fetch,
  s: AdminSession,
  callbackUrl: string,
): Promise<void> {
  const data = await graphql(
    f,
    s,
    `
      mutation Uninstalled($callbackUrl: URL!) {
        webhookSubscriptionCreate(
          topic: APP_UNINSTALLED
          webhookSubscription: { callbackUrl: $callbackUrl, format: JSON }
        ) {
          userErrors {
            field
            message
          }
        }
      }
    `,
    { callbackUrl },
  );
  throwUserErrors(data.webhookSubscriptionCreate);
}

/** Remove this app's app/uninstalled subscriptions (the Leave action). */
export async function unsubscribeUninstalled(f: Fetch, s: AdminSession): Promise<void> {
  const data = await graphql(
    f,
    s,
    `
      query Subscriptions {
        webhookSubscriptions(first: 20, topics: [APP_UNINSTALLED]) {
          nodes {
            id
          }
        }
      }
    `,
  );
  const nodes = obj(data.webhookSubscriptions).nodes;
  if (!Array.isArray(nodes)) return;
  for (const node of nodes) {
    const id = obj(node).id;
    if (typeof id !== "string") continue;
    const out = await graphql(
      f,
      s,
      `
        mutation Remove($id: ID!) {
          webhookSubscriptionDelete(id: $id) {
            userErrors {
              field
              message
            }
          }
        }
      `,
      { id },
    );
    throwUserErrors(out.webhookSubscriptionDelete);
  }
}
