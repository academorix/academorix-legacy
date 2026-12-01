/*
 * Academorix for Shopify: the embedded app, one small Cloudflare Worker with no database.
 *
 * PRIVACY: this app holds no shop customer data and stores nothing. The three mandatory privacy
 * webhooks (customers/data_request, customers/redact, shop/redact) are verified and answered 200
 * with nothing to report or erase, because no customer, order or product of any shop ever reaches
 * this Worker (the app asks for no access scopes). The only thing kept for a shop is one metafield
 * on its own app installation, holding PUBLIC values (the academy's website address and its
 * publishable key) and the connection's left proof SEALED with the app's client secret (`seal.ts`),
 * which Shopify removes with the installation; the uninstall subscription's address carries the same
 * public values and the same seal.
 *
 * Routes
 *   GET  /                      the embedded screen (needs ?shop=<name>.myshopify.com from Shopify)
 *   GET  /assets/*              the screen's script, style and fonts
 *   GET  /api/status            session token: is this shop connected? (and the shop's address)
 *   POST /api/connection        session token: store the approved connection for the theme blocks
 *                               (only for the session's own shop address or its primary domain)
 *   POST /api/disconnect        session token: Leave (clear the metafield, tell Academorix with the
 *                               connection's left proof)
 *   POST /webhooks/compliance   the three privacy webhooks (HMAC), answered 200, nothing stored
 *   POST /webhooks/uninstalled  app/uninstalled (HMAC): tells Academorix the shop left (with the
 *                               left proof opened from the address's seal)
 *   GET  /health                answers whether the Worker is configured (names only)
 * The page itself talks to Academorix' public connect endpoints (request a code, poll the answer);
 * see README.md and apps/academorix/docs/src/internal/integrations/connect-contract.md.
 */
import {
  KEY_PATTERN,
  SECRET_PATTERN,
  SITE_HOST_PATTERN,
  httpsOrigin,
  keyHealth,
  pollAnswer,
  publicView,
  shopBelongsToSession,
  tellLeft,
  type Fetch,
  type StoredConnection,
} from "./core/connect.ts";
import { missingNames, readConfig, type Config, type Env } from "./core/env.ts";
import { bearerToken, SHOP_HOST, SessionTokenError, verifySessionToken } from "./core/jwt.ts";
import { contentSecurityPolicy, renderPage } from "./core/page.ts";
import {
  ShopifyError,
  clearConnection,
  exchangeToken,
  primaryAddress,
  readConnection,
  subscribeUninstalled,
  unsubscribeUninstalled,
  writeConnection,
  type AdminSession,
} from "./core/shopify.ts";
import { openLeftProof, sealLeftProof } from "./core/seal.ts";
import { pickLang } from "./core/texts.ts";
import { verifyWebhook } from "./core/webhooks.ts";

export interface Deps {
  /** The network, for tests to replace. */
  fetch?: Fetch;
  /** Milliseconds since the epoch, for tests to replace. */
  now?: number;
}

const MAX_WEBHOOK_BYTES = 1_048_576;

const BASE_HEADERS: Record<string, string> = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "cache-control": "no-store",
  "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...BASE_HEADERS, "content-type": "application/json; charset=utf-8" },
  });
}

const plain = (status: number, text: string): Response =>
  new Response(text, {
    status,
    headers: { ...BASE_HEADERS, "content-type": "text/plain; charset=utf-8" },
  });

const fail = (status: number, error: string) => json(status, { error });

/** The shop from Shopify's own `shop` query value: <name>.myshopify.com, or null. */
const shopParam = (raw: string | null): string | null => {
  const v = (raw ?? "").trim().toLowerCase();
  return SHOP_HOST.test(v) ? v : null;
};

// --- the screen ------------------------------------------------------------------------------

function screen(request: Request, config: Config): Response {
  const url = new URL(request.url);
  const shop = shopParam(url.searchParams.get("shop"));
  const lang = pickLang(url.searchParams.get("locale"), request.headers.get("accept-language"));
  if (!shop) {
    // Opened outside Shopify admin: nothing to show, and nothing may frame it.
    return new Response("Open Academorix from your Shopify admin.", {
      status: 400,
      headers: {
        ...BASE_HEADERS,
        "content-type": "text/plain; charset=utf-8",
        "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
      },
    });
  }
  const html = renderPage({ lang, apiKey: config.apiKey, apiOrigin: config.apiOrigin });
  return new Response(html, {
    headers: {
      ...BASE_HEADERS,
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": contentSecurityPolicy(shop, config.apiOrigin),
      "content-language": lang,
    },
  });
}

async function asset(request: Request, env: Env): Promise<Response> {
  if (!env.ASSETS) return plain(404, "Not found");
  const res = await env.ASSETS.fetch(request);
  if (!res.ok) return plain(404, "Not found");
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(BASE_HEADERS)) headers.set(k, v);
  headers.set("cache-control", "public, max-age=3600");
  return new Response(res.body, { status: res.status, headers });
}

// --- the page's calls (session token) --------------------------------------------------------

async function admin(
  request: Request,
  config: Config,
  deps: Required<Deps>,
): Promise<{ session: AdminSession } | Response> {
  const token = bearerToken(request.headers.get("authorization"));
  if (!token) return fail(401, "session");
  let shop: string;
  try {
    ({ shop } = await verifySessionToken(token, {
      secret: config.apiSecret,
      apiKey: config.apiKey,
      now: deps.now,
    }));
  } catch (error) {
    if (error instanceof SessionTokenError) return fail(401, "session");
    throw error;
  }
  try {
    return {
      session: await exchangeToken(deps.fetch, {
        shop,
        apiKey: config.apiKey,
        apiSecret: config.apiSecret,
        sessionToken: token,
      }),
    };
  } catch (error) {
    if (error instanceof ShopifyError) return fail(502, "shopify");
    throw error;
  }
}

/**
 * The address Shopify calls when this shop's app is uninstalled, carrying what `left` needs: the
 * connection's public values and, when there is one, its left proof SEALED (`p`, `seal.ts`), never
 * the proof itself.
 */
export function uninstalledCallback(origin: string, shop: string, c: StoredConnection): string {
  const url = new URL("/webhooks/uninstalled", origin);
  url.searchParams.set("d", shop);
  url.searchParams.set("h", new URL(c.site).hostname);
  url.searchParams.set("k", c.key);
  url.searchParams.set("s", c.shop);
  if (c.leftSeal) url.searchParams.set("p", c.leftSeal);
  return url.toString();
}

async function statusRoute(
  request: Request,
  config: Config,
  deps: Required<Deps>,
): Promise<Response> {
  const a = await admin(request, config, deps);
  if (a instanceof Response) return a;
  const { session } = a;
  try {
    const { connection } = await readConnection(deps.fetch, session);
    if (connection) {
      return json(200, {
        state: "connected",
        connection: publicView(connection),
        health: await keyHealth(deps.fetch, config.apiOrigin, connection),
      });
    }
    const primary = await primaryAddress(deps.fetch, session);
    return json(200, {
      state: "not_connected",
      suggestedShop: httpsOrigin(primary) ?? `https://${session.shop}`,
    });
  } catch (error) {
    if (error instanceof ShopifyError) return fail(502, "shopify");
    throw error;
  }
}

async function connectRoute(
  request: Request,
  config: Config,
  deps: Required<Deps>,
): Promise<Response> {
  const a = await admin(request, config, deps);
  if (a instanceof Response) return a;
  const { session } = a;
  const body = (await request.json().catch(() => null)) as {
    code?: unknown;
    poll?: unknown;
  } | null;
  const code = String(body?.code ?? "");
  const poll = String(body?.poll ?? "");
  if (!SECRET_PATTERN.test(code) || !SECRET_PATTERN.test(poll)) return fail(400, "request");

  // Never trust the page for what to store: read the answer from Academorix ourselves.
  let answer;
  try {
    answer = await pollAnswer(deps.fetch, config.apiOrigin, code, poll);
  } catch (error) {
    return fail(error instanceof Error && error.message === "rate_limited" ? 429 : 502, "api");
  }
  if (answer.state === "invalid")
    return fail(
      answer.reason === "no_site" ? 422 : 502,
      answer.reason === "no_site" ? "site" : "api",
    );
  if (answer.state !== "approved") return json(409, { error: "not_approved", state: answer.state });

  // The shop address the page typed must be this session's own shop: its myshopify.com address or
  // its primary domain as Shopify answers for this session. Anything else is refused, unechoed.
  const own = `https://${session.shop}`;
  const primary = answer.connection.shop === own ? null : await primaryAddress(deps.fetch, session);
  if (!shopBelongsToSession(answer.connection.shop, session.shop, primary))
    return fail(403, "shop_mismatch");

  // The left proof is kept only sealed with the client secret, bound to this connection.
  const connection: StoredConnection = answer.leftProof
    ? {
        ...answer.connection,
        leftSeal: await sealLeftProof(answer.leftProof, config.apiSecret, answer.connection),
      }
    : answer.connection;

  try {
    const { installationId } = await readConnection(deps.fetch, session);
    await writeConnection(deps.fetch, session, installationId, connection);
    // Best effort: without it an uninstall is simply not marked in the console.
    let uninstallHook = true;
    try {
      await subscribeUninstalled(
        deps.fetch,
        session,
        uninstalledCallback(new URL(request.url).origin, session.shop, connection),
      );
    } catch {
      uninstallHook = false;
    }
    return json(200, {
      state: "connected",
      connection: publicView(connection),
      health: "ok",
      uninstallHook,
    });
  } catch (error) {
    if (error instanceof ShopifyError) return fail(502, "shopify");
    throw error;
  }
}

async function disconnectRoute(
  request: Request,
  config: Config,
  deps: Required<Deps>,
): Promise<Response> {
  const a = await admin(request, config, deps);
  if (a instanceof Response) return a;
  const { session } = a;
  try {
    const { installationId, connection } = await readConnection(deps.fetch, session);
    if (connection) {
      await clearConnection(deps.fetch, session, installationId);
      await unsubscribeUninstalled(deps.fetch, session).catch(() => undefined);
      const leftProof = await openLeftProof(connection.leftSeal, config.apiSecret, connection);
      await tellLeft(deps.fetch, config.apiOrigin, connection, leftProof);
    }
    return json(200, { ok: true });
  } catch (error) {
    if (error instanceof ShopifyError) return fail(502, "shopify");
    throw error;
  }
}

// --- webhooks (HMAC) -------------------------------------------------------------------------

/** The webhook's raw body once its HMAC checks out, else the refusing response. */
async function verifiedBody(request: Request, config: Config): Promise<Response | ArrayBuffer> {
  const length = Number(request.headers.get("content-length") ?? "0");
  if (length > MAX_WEBHOOK_BYTES) return plain(413, "Too large");
  const raw = await request.arrayBuffer();
  if (raw.byteLength > MAX_WEBHOOK_BYTES) return plain(413, "Too large");
  const ok = await verifyWebhook(
    raw,
    request.headers.get("x-shopify-hmac-sha256"),
    config.apiSecret,
  );
  return ok ? raw : plain(401, "Unauthorized");
}

async function signedBody(request: Request, config: Config): Promise<Response | null> {
  const body = await verifiedBody(request, config);
  return body instanceof Response ? body : null;
}

/**
 * The shop an app/uninstalled body names (`myshopify_domain`, else `domain` when that is itself a
 * myshopify host), lower-cased, or null. Only the HMAC-verified body is read.
 */
function shopFromBody(raw: ArrayBuffer): string | null {
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(raw));
    if (!parsed || typeof parsed !== "object") return null;
    const o = parsed as Record<string, unknown>;
    for (const v of [o.myshopify_domain, o.domain]) {
      const host = typeof v === "string" ? v.trim().toLowerCase() : "";
      if (SHOP_HOST.test(host)) return host;
    }
  } catch {
    // not JSON: no shop
  }
  return null;
}

/** customers/data_request, customers/redact, shop/redact: nothing is held, so nothing to do. */
async function compliance(request: Request, config: Config): Promise<Response> {
  return (await signedBody(request, config)) ?? plain(200, "ok");
}

async function uninstalled(
  request: Request,
  config: Config,
  deps: Required<Deps>,
): Promise<Response> {
  const verified = await verifiedBody(request, config);
  if (verified instanceof Response) return verified;
  // The shop comes ONLY from the HMAC-verified body: the query and the X-Shopify-Shop-Domain
  // header are not covered by the HMAC, so neither is ever acted on by itself. The address's `d`
  // must match the shop the signed body names (a body signed for another shop is refused).
  const shop = shopFromBody(verified);
  if (!shop) return plain(400, "Bad request");
  const q = new URL(request.url).searchParams;
  const d = (q.get("d") ?? "").toLowerCase();
  if (d !== shop) return plain(401, "Unauthorized");
  const h = q.get("h") ?? "";
  const k = q.get("k") ?? "";
  const s = httpsOrigin(q.get("s"));
  // Well-formed public values (the connection's own, which the body cannot carry); else just 200.
  // The left proof is opened from its seal for this very key and shop; a seal that does not open
  // (another connection's, changed, or none) sends no proof, and the mark is recorded unproven.
  if (SITE_HOST_PATTERN.test(h) && KEY_PATTERN.test(k) && s) {
    const leftProof = await openLeftProof(q.get("p"), config.apiSecret, { key: k, shop: s });
    await tellLeft(
      deps.fetch,
      config.apiOrigin,
      { site: `https://${h}`, key: k, shop: s },
      leftProof,
    );
  }
  return plain(200, "ok");
}

// --- the Worker ------------------------------------------------------------------------------

export async function handle(request: Request, env: Env, deps: Deps = {}): Promise<Response> {
  const d: Required<Deps> = {
    fetch: deps.fetch ?? ((input, init) => fetch(input, init)),
    now: deps.now ?? Date.now(),
  };
  const { pathname } = new URL(request.url);
  const method = request.method;

  if (pathname === "/health" && method === "GET")
    return json(200, { ok: true, missing: missingNames(env) });

  const config = readConfig(env);
  if (!config) return json(503, { error: "not_configured", missing: missingNames(env) });

  if (pathname === "/" && method === "GET") return screen(request, config);
  if (pathname.startsWith("/assets/") && (method === "GET" || method === "HEAD"))
    return asset(request, env);

  try {
    if (pathname === "/api/status" && method === "GET")
      return await statusRoute(request, config, d);
    if (pathname === "/api/connection" && method === "POST")
      return await connectRoute(request, config, d);
    if (pathname === "/api/disconnect" && method === "POST")
      return await disconnectRoute(request, config, d);
    if (pathname === "/webhooks/compliance" && method === "POST")
      return await compliance(request, config);
    if (pathname === "/webhooks/uninstalled" && method === "POST")
      return await uninstalled(request, config, d);
  } catch {
    return fail(500, "internal");
  }
  return plain(404, "Not found");
}

export default {
  fetch: (request: Request, env: Env): Promise<Response> => handle(request, env),
};
