/*
 * Shared test helpers. Every secret here is made locally, per run, from random bytes: no real
 * client secret, key or token exists in this folder.
 */
import { createHmac, randomBytes } from "node:crypto";

export const SECRET = randomBytes(32).toString("hex");
export const API_KEY = `client-${randomBytes(6).toString("hex")}`;
export const NOW = Date.UTC(2026, 10, 17, 10, 0, 0);
export const API = "https://api.academorix.test";
export const SHOP = "shop-one.myshopify.com";
export const STOREFRONT = "https://shop.one.example";
export const CODE = "c".repeat(43);
export const POLL = "p".repeat(43);
export const PK = `pk_live_ae1_${"Q".repeat(32)}`;
/** A connection's left proof, made here per run (Academorix makes the real ones). */
export const PROOF = randomBytes(32).toString("base64url");

const b64 = (value) =>
  Buffer.from(typeof value === "string" ? value : JSON.stringify(value)).toString("base64url");

export function claims(over = {}) {
  const s = Math.floor(NOW / 1000);
  return {
    iss: `https://${SHOP}/admin`,
    dest: `https://${SHOP}`,
    aud: API_KEY,
    sub: "42",
    exp: s + 60,
    nbf: s - 5,
    iat: s - 5,
    jti: randomBytes(8).toString("hex"),
    ...over,
  };
}

/** A session token signed with `secret` (the local one unless a test says otherwise). */
export function sign(
  payload = claims(),
  { secret = SECRET, header = { alg: "HS256", typ: "JWT" } } = {},
) {
  const head = b64(header);
  const body = b64(payload);
  const sig = createHmac("sha256", secret).update(`${head}.${body}`).digest("base64url");
  return `${head}.${body}.${sig}`;
}

export const env = (over = {}) => ({
  SHOPIFY_API_KEY: API_KEY,
  SHOPIFY_API_SECRET: SECRET,
  ACADEMORIX_API_URL: API,
  ...over,
});

export const webhookSignature = (body, secret = SECRET) =>
  createHmac("sha256", secret).update(body).digest("base64");

export const approvedAnswer = (over = {}) => ({
  state: "approved",
  key: PK,
  kind: "live",
  shop: STOREFRONT,
  academyName: "Elite Sports Academy",
  siteHost: "elite.sites.academorix.test",
  approvedByName: "",
  approvedAt: "2026-11-17T09:58:00.000Z",
  ...over,
});

const reply = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });

/**
 * A pretend network for the Worker: Shopify's token exchange and Admin API, and Academorix'
 * public endpoints. `state` is what the shop currently holds; `calls` is every request made.
 */
export function network({
  poll = { state: "pending" },
  metafield = null,
  access = { sites: [STOREFRONT], test: false },
  primary = STOREFRONT,
} = {}) {
  const state = {
    metafield,
    deleted: false,
    subscriptions: [],
    removed: [],
    left: [],
    saved: null,
  };
  const calls = [];
  const fetchImpl = async (input, init = {}) => {
    const url = String(input);
    const body = init.body ? JSON.parse(String(init.body)) : null;
    calls.push({ url, method: init.method ?? "GET", body, headers: init.headers ?? {} });
    if (url === `https://${SHOP}/admin/oauth/access_token`)
      return reply({ access_token: "online-test-token", scope: "" });
    if (url.startsWith(`https://${SHOP}/admin/api/`)) {
      const q = body.query;
      if (q.includes("ReadConnection"))
        return reply({
          data: {
            currentAppInstallation: {
              id: "gid://shopify/AppInstallation/1",
              metafield: state.metafield ? { value: state.metafield } : null,
            },
          },
        });
      if (q.includes("SaveConnection")) {
        state.saved = body.variables.metafields[0];
        state.metafield = state.saved.value;
        return reply({ data: { metafieldsSet: { userErrors: [] } } });
      }
      if (q.includes("ClearConnection")) {
        state.deleted = true;
        state.metafield = null;
        return reply({ data: { metafieldsDelete: { userErrors: [] } } });
      }
      if (q.includes("Primary"))
        return reply({ data: { shop: { primaryDomain: { url: primary } } } });
      if (q.includes("Uninstalled")) {
        state.subscriptions.push(body.variables.callbackUrl);
        return reply({ data: { webhookSubscriptionCreate: { userErrors: [] } } });
      }
      if (q.includes("Subscriptions"))
        return reply({
          data: {
            webhookSubscriptions: {
              nodes: state.subscriptions.map((_, i) => ({
                id: `gid://shopify/WebhookSubscription/${i + 1}`,
              })),
            },
          },
        });
      if (q.includes("Remove")) {
        state.removed.push(body.variables.id);
        return reply({ data: { webhookSubscriptionDelete: { userErrors: [] } } });
      }
    }
    if (url === `${API}/sites/connect/poll`) return reply(poll);
    if (url === `${API}/sites/connect/left`) {
      state.left.push(body);
      return reply({ ok: true });
    }
    if (url.startsWith(`${API}/sites/widget-access`))
      return access === 404 ? reply({ code: "not_found" }, 404) : reply(access);
    return reply({ error: "unexpected" }, 500);
  };
  return { fetch: fetchImpl, calls, state };
}

export const call = (
  handle,
  path,
  { method = "GET", token, body, headers = {}, search = "", e = env(), deps } = {},
) => {
  const init = {
    method,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
  };
  if (body !== undefined) init.body = typeof body === "string" ? body : JSON.stringify(body);
  return handle(new Request(`https://app.academorix.test${path}${search}`, init), e, deps);
};
