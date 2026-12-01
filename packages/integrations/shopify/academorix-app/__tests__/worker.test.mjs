/*
 * The Worker's routes against a pretend Shopify and a pretend Academorix API (helpers.mjs network):
 * the screen and its headers, the session-token gate, status, the approved connection stored for
 * the theme blocks, Leave.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { SEAL_PATTERN } from "../src/core/connect.ts";
import { handle, uninstalledCallback } from "../src/index.ts";
import { sealLeftProof } from "../src/core/seal.ts";
import {
  API,
  API_KEY,
  CODE,
  NOW,
  PK,
  POLL,
  PROOF,
  SECRET,
  SHOP,
  STOREFRONT,
  approvedAnswer,
  call,
  claims,
  env,
  network,
  sign,
} from "./helpers.mjs";

const token = () => sign();
const deps = (net) => ({ fetch: net.fetch, now: NOW });

const stored = (over = {}) =>
  JSON.stringify({
    v: 1,
    site: "https://elite.sites.academorix.test",
    key: PK,
    shop: STOREFRONT,
    academyName: "Elite Sports Academy",
    approvedAt: "2026-11-17T09:58:00.000Z",
    ...over,
  });

// --- the screen ----------------------------------------------------------------------------

test("GET / with a shop: the screen, with a CSP that frames only for Shopify admin and that shop", async () => {
  const res = await call(handle, "/", { search: `?shop=${SHOP}&host=abc&embedded=1&locale=ar` });
  assert.equal(res.status, 200);
  const csp = res.headers.get("content-security-policy");
  assert.match(
    csp,
    /frame-ancestors https:\/\/admin\.shopify\.com https:\/\/shop-one\.myshopify\.com(;|$)/,
  );
  assert.match(csp, /script-src 'self' https:\/\/cdn\.shopify\.com(;|$)/);
  assert.ok(csp.includes(`connect-src 'self' ${API}`));
  assert.equal(res.headers.get("x-frame-options"), null, "X-Frame-Options would block the embed");
  assert.equal(res.headers.get("set-cookie"), null, "no cookie, ever");
  assert.equal(res.headers.get("cache-control"), "no-store");
  const html = await res.text();
  assert.match(html, /<html lang="ar" dir="rtl">/);
  assert.ok(html.includes(`<meta name="shopify-api-key" content="${API_KEY}">`));
  assert.ok(!html.includes(SECRET), "the secret is never in the page");
});

test("GET / without a valid shop is refused and cannot be framed", async () => {
  for (const search of [
    "",
    "?shop=evil.example.com",
    "?shop=a.myshopify.com.evil.example",
    "?shop=x%22%3E.myshopify.com",
  ]) {
    const res = await call(handle, "/", { search });
    assert.equal(res.status, 400, search);
    assert.match(res.headers.get("content-security-policy"), /frame-ancestors 'none'/);
  }
});

test("the shop in the query is only used after it passes the myshopify.com pattern", async () => {
  const res = await call(handle, "/", { search: "?shop=Shop-One.MyShopify.com" });
  assert.match(res.headers.get("content-security-policy"), /https:\/\/shop-one\.myshopify\.com/);
});

test("a Worker without its names answers 503 and names them, never a value", async () => {
  const res = await call(handle, "/", {
    search: `?shop=${SHOP}`,
    e: env({ SHOPIFY_API_KEY: undefined, SHOPIFY_API_SECRET: "" }),
  });
  assert.equal(res.status, 503);
  assert.deepEqual((await res.json()).missing, ["SHOPIFY_API_KEY", "SHOPIFY_API_SECRET"]);
  const health = await call(handle, "/health", { e: env({ SHOPIFY_API_SECRET: "" }) });
  assert.equal(health.status, 200);
  assert.ok(!JSON.stringify(await health.json()).includes(SECRET));
});

test("/assets/* is served from the assets binding with the security headers added", async () => {
  const seen = [];
  const e = env({
    ASSETS: {
      fetch: async (r) => (
        seen.push(new URL(r.url).pathname),
        new Response("body{}", { headers: { "content-type": "text/css" } })
      ),
    },
  });
  const res = await call(handle, "/assets/app.css", { e });
  assert.equal(res.status, 200);
  assert.deepEqual(seen, ["/assets/app.css"]);
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.equal((await call(handle, "/assets/app.css", { e: env() })).status, 404);
});

test("unknown paths are 404", async () => {
  assert.equal((await call(handle, "/nothing")).status, 404);
  assert.equal((await call(handle, "/api/status", { method: "POST" })).status, 404);
});

// --- the session-token gate ----------------------------------------------------------------

test("every /api route needs a good session token and calls nothing without one", async () => {
  for (const [path, method] of [
    ["/api/status", "GET"],
    ["/api/connection", "POST"],
    ["/api/disconnect", "POST"],
  ]) {
    for (const t of [
      undefined,
      "a.b.c",
      sign(claims({ aud: "other" })),
      sign(claims(), { secret: "x".repeat(64) }),
    ]) {
      const net = network();
      const res = await call(handle, path, {
        method,
        token: t,
        body: method === "POST" ? {} : undefined,
        deps: deps(net),
      });
      assert.equal(res.status, 401, `${path} ${t?.slice(0, 6)}`);
      assert.equal(net.calls.length, 0);
    }
  }
});

test("the token exchange uses the shop from the token, never from the request", async () => {
  const net = network();
  await call(handle, "/api/status", {
    token: token(),
    search: "?shop=other.myshopify.com",
    deps: deps(net),
  });
  assert.equal(net.calls[0].url, `https://${SHOP}/admin/oauth/access_token`);
  assert.equal(net.calls[0].body.client_id, API_KEY);
  assert.equal(net.calls[0].body.grant_type, "urn:ietf:params:oauth:grant-type:token-exchange");
  assert.ok(net.calls.every((c) => !c.url.includes("other.myshopify.com")));
});

test("a failed token exchange is a 502 for the page, not a crash", async () => {
  const res = await call(handle, "/api/status", {
    token: token(),
    deps: { now: NOW, fetch: async () => new Response("{}", { status: 400 }) },
  });
  assert.equal(res.status, 502);
  assert.deepEqual(await res.json(), { error: "shopify" });
});

// --- status --------------------------------------------------------------------------------

test("status: not connected suggests the shop's primary address", async () => {
  const net = network();
  const res = await call(handle, "/api/status", { token: token(), deps: deps(net) });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { state: "not_connected", suggestedShop: STOREFRONT });
});

test("status: connected shows the academy, the key only as prefix and last four, and the key's health", async () => {
  const net = network({ metafield: stored() });
  const answer = await (
    await call(handle, "/api/status", { token: token(), deps: deps(net) })
  ).json();
  assert.equal(answer.state, "connected");
  assert.equal(answer.health, "ok");
  assert.equal(answer.connection.academyName, "Elite Sports Academy");
  assert.equal(answer.connection.keyHint, `${PK.slice(0, 12)}…${PK.slice(-4)}`);
  assert.ok(!JSON.stringify(answer).includes(PK), "the whole key never goes to the page");
});

test("status: a shop not on the key's list, or a stopped key, is said", async () => {
  const notListed = network({
    metafield: stored(),
    access: { sites: ["https://other.example"], test: false },
  });
  assert.equal(
    (await (await call(handle, "/api/status", { token: token(), deps: deps(notListed) })).json())
      .health,
    "not_listed",
  );
  const stopped = network({ metafield: stored(), access: 404 });
  assert.equal(
    (await (await call(handle, "/api/status", { token: token(), deps: deps(stopped) })).json())
      .health,
    "stopped",
  );
  const wild = network({
    metafield: stored({ shop: "https://shop.one.example" }),
    access: { sites: ["https://*.one.example"], test: false },
  });
  assert.equal(
    (await (await call(handle, "/api/status", { token: token(), deps: deps(wild) })).json()).health,
    "ok",
  );
});

test("status: a metafield that is not ours or is damaged counts as not connected", async () => {
  for (const value of [
    "not json",
    stored({ key: "sk_live_nope" }),
    stored({ site: "http://elite.example" }),
    stored({ v: 2 }),
  ]) {
    const net = network({ metafield: value });
    assert.equal(
      (await (await call(handle, "/api/status", { token: token(), deps: deps(net) })).json()).state,
      "not_connected",
    );
  }
});

// --- connecting ----------------------------------------------------------------------------

test("connect: reads the approved answer itself and stores public values in the app installation", async () => {
  const net = network({ poll: approvedAnswer() });
  const res = await call(handle, "/api/connection", {
    method: "POST",
    token: token(),
    body: { code: CODE, poll: POLL },
    deps: deps(net),
  });
  assert.equal(res.status, 200);
  const saved = net.state.saved;
  assert.equal(saved.ownerId, "gid://shopify/AppInstallation/1");
  assert.equal(saved.namespace, "academorix");
  assert.equal(saved.key, "connection");
  assert.equal(saved.type, "json");
  assert.deepEqual(JSON.parse(saved.value), {
    v: 1,
    site: "https://elite.sites.academorix.test",
    key: PK,
    shop: STOREFRONT,
    academyName: "Elite Sports Academy",
    approvedAt: "2026-11-17T09:58:00.000Z",
  });
  // The uninstall subscription carries what `left` needs.
  const [hook] = net.state.subscriptions;
  const url = new URL(hook);
  assert.equal(url.pathname, "/webhooks/uninstalled");
  assert.equal(url.searchParams.get("k"), PK);
  assert.equal(url.searchParams.get("d"), SHOP);
  assert.equal(url.searchParams.get("h"), "elite.sites.academorix.test");
  const body = await res.json();
  assert.equal(body.state, "connected");
  assert.ok(!JSON.stringify(body).includes(PK));
});

test("connect: the approver's name is kept only when Academorix sent one", async () => {
  const net = network({ poll: approvedAnswer({ approvedByName: "Reem Haddad" }) });
  await call(handle, "/api/connection", {
    method: "POST",
    token: token(),
    body: { code: CODE, poll: POLL },
    deps: deps(net),
  });
  assert.equal(JSON.parse(net.state.saved.value).approvedByName, "Reem Haddad");
});

test("connect: nothing is stored unless Academorix says approved", async () => {
  for (const state of ["pending", "declined", "expired"]) {
    const net = network({ poll: { state } });
    const res = await call(handle, "/api/connection", {
      method: "POST",
      token: token(),
      body: { code: CODE, poll: POLL },
      deps: deps(net),
    });
    assert.equal(res.status, 409);
    assert.equal((await res.json()).state, state);
    assert.equal(net.state.saved, null);
  }
});

test("connect: an approved answer with no website address, or a bad key, is refused", async () => {
  const none = network({ poll: approvedAnswer({ siteHost: null }) });
  assert.equal(
    (
      await call(handle, "/api/connection", {
        method: "POST",
        token: token(),
        body: { code: CODE, poll: POLL },
        deps: deps(none),
      })
    ).status,
    422,
  );
  const bad = network({ poll: approvedAnswer({ key: "sk_live_not_a_publishable_key" }) });
  assert.equal(
    (
      await call(handle, "/api/connection", {
        method: "POST",
        token: token(),
        body: { code: CODE, poll: POLL },
        deps: deps(bad),
      })
    ).status,
    502,
  );
  assert.equal(bad.state.saved, null);
});

test("connect: a malformed code or poll value never reaches Academorix", async () => {
  const net = network({ poll: approvedAnswer() });
  for (const body of [
    {},
    { code: "short", poll: POLL },
    { code: CODE, poll: "x".repeat(44) },
    "not json",
  ]) {
    const res = await call(handle, "/api/connection", {
      method: "POST",
      token: token(),
      body,
      deps: deps(net),
    });
    assert.equal(res.status, 400);
  }
  assert.ok(net.calls.every((c) => !c.url.startsWith(API)));
});

// The address the page typed comes back in the approved answer; it is stored only when it is the
// session's own shop (its myshopify.com address, or its primary domain as Shopify answers).

const connectWith = (net) =>
  call(handle, "/api/connection", {
    method: "POST",
    token: token(),
    body: { code: CODE, poll: POLL },
    deps: deps(net),
  });

test("connect: the session's own myshopify.com address is accepted", async () => {
  const net = network({ poll: approvedAnswer({ shop: `https://${SHOP}` }), primary: null });
  const res = await connectWith(net);
  assert.equal(res.status, 200);
  assert.equal(JSON.parse(net.state.saved.value).shop, `https://${SHOP}`);
  // No need to ask Shopify for the primary domain when the address is the session's own.
  assert.ok(net.calls.every((c) => !c.body?.query?.includes("Primary")));
});

test("connect: the shop's primary domain, read from Shopify for this session, is accepted", async () => {
  const net = network({ poll: approvedAnswer(), primary: "https://shop.one.example/" });
  assert.equal((await connectWith(net)).status, 200);
  assert.equal(JSON.parse(net.state.saved.value).shop, STOREFRONT);
});

test("connect: a foreign shop typed on the page is refused and nothing is stored", async () => {
  for (const shop of [
    "https://other-shop.myshopify.com",
    "https://foreign.example",
    // Look-alikes of the session's own address, and port or path tricks on it.
    `https://${SHOP}.attacker.example`,
    "https://evil.myshopify.com.attacker.example",
    `https://${SHOP}:8443`,
    `https://${SHOP}/admin`,
    `https://attacker.example/${SHOP}`,
    `https://${SHOP}@attacker.example`,
    `https://${SHOP.toUpperCase()}`,
  ]) {
    const net = network({ poll: approvedAnswer({ shop }) });
    const res = await connectWith(net);
    assert.ok(res.status >= 400, `${shop} refused`);
    const text = await res.text();
    assert.ok(
      !text.includes("attacker") && !text.includes("other-shop"),
      "the value is not echoed",
    );
    assert.equal(net.state.saved, null, `${shop} stored nothing`);
    assert.deepEqual(net.state.subscriptions, [], `${shop} subscribed nothing`);
  }
});

test("connect: a typed shop that is not the primary domain Shopify names is refused with a coded 403", async () => {
  const net = network({ poll: approvedAnswer({ shop: "https://foreign.example" }) });
  const res = await connectWith(net);
  assert.equal(res.status, 403);
  assert.deepEqual(await res.json(), { error: "shop_mismatch" });
  assert.equal(net.state.saved, null);
});

test("connect: when the primary domain cannot be read only the myshopify.com address is accepted", async () => {
  const net = network({ poll: approvedAnswer(), primary: null });
  const res = await connectWith(net);
  assert.equal(res.status, 403);
  assert.equal(net.state.saved, null);
});

test("connect: a token with a missing or bad dest never gets as far as Academorix", async () => {
  for (const dest of [
    undefined,
    "",
    "https://evil.myshopify.com.attacker.example",
    `https://${SHOP}:443`,
  ]) {
    const net = network({ poll: approvedAnswer() });
    const res = await call(handle, "/api/connection", {
      method: "POST",
      token: sign(claims({ dest })),
      body: { code: CODE, poll: POLL },
      deps: deps(net),
    });
    assert.equal(res.status, 401);
    assert.equal(net.calls.length, 0);
  }
});

test("connect: when the uninstall subscription fails the connection still holds", async () => {
  const net = network({ poll: approvedAnswer() });
  const inner = net.fetch;
  const f = async (url, init) =>
    String(init?.body ?? "").includes("Uninstalled")
      ? new Response("{}", { status: 500 })
      : inner(url, init);
  const res = await call(handle, "/api/connection", {
    method: "POST",
    token: token(),
    body: { code: CODE, poll: POLL },
    deps: { fetch: f, now: NOW },
  });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).uninstallHook, false);
  assert.ok(net.state.saved);
});

// --- leaving -------------------------------------------------------------------------------

test("leave: clears the metafield, removes the uninstall subscription, tells Academorix", async () => {
  const net = network({ metafield: stored() });
  net.state.subscriptions.push("https://app.academorix.test/webhooks/uninstalled?x=1");
  const res = await call(handle, "/api/disconnect", {
    method: "POST",
    token: token(),
    deps: deps(net),
  });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  assert.equal(net.state.deleted, true);
  assert.equal(net.state.removed.length, 1);
  assert.deepEqual(net.state.left, [
    { host: "elite.sites.academorix.test", key: PK, shop: STOREFRONT },
  ]);
});

test("leave: with nothing connected does nothing and still answers ok", async () => {
  const net = network();
  const res = await call(handle, "/api/disconnect", {
    method: "POST",
    token: token(),
    deps: deps(net),
  });
  assert.equal(res.status, 200);
  assert.equal(net.state.deleted, false);
  assert.deepEqual(net.state.left, []);
});

test("uninstalledCallback carries only public values, on this Worker's own address", () => {
  const url = uninstalledCallback("https://app.academorix.test", SHOP, JSON.parse(stored()));
  assert.ok(url.startsWith("https://app.academorix.test/webhooks/uninstalled?"));
  assert.ok(!url.includes(SECRET));
  assert.equal(new URL(url).searchParams.get("p"), null, "no seal, no p");
});

// --- the left proof (ACA-2625) -------------------------------------------------------------

test("connect: the left proof is kept only sealed, in the metafield and the uninstall address", async () => {
  const net = network({ poll: approvedAnswer({ leftProof: PROOF }) });
  const res = await call(handle, "/api/connection", {
    method: "POST",
    token: token(),
    body: { code: CODE, poll: POLL },
    deps: deps(net),
  });
  assert.equal(res.status, 200);
  const value = JSON.parse(net.state.saved.value);
  assert.match(value.leftSeal, SEAL_PATTERN);
  assert.ok(!net.state.saved.value.includes(PROOF), "the metafield never holds the proof");
  assert.equal(value.leftProof, undefined);
  const hook = new URL(net.state.subscriptions[0]);
  assert.equal(hook.searchParams.get("p"), value.leftSeal);
  assert.ok(!hook.toString().includes(PROOF), "the address never holds the proof");
  // The page sees neither.
  const page = JSON.stringify(await res.json());
  assert.ok(!page.includes(PROOF) && !page.includes(value.leftSeal));
});

test("connect: a malformed proof from the API is not kept", async () => {
  const net = network({ poll: approvedAnswer({ leftProof: "short" }) });
  await call(handle, "/api/connection", {
    method: "POST",
    token: token(),
    body: { code: CODE, poll: POLL },
    deps: deps(net),
  });
  assert.equal(JSON.parse(net.state.saved.value).leftSeal, undefined);
  assert.equal(new URL(net.state.subscriptions[0]).searchParams.get("p"), null);
});

test("leave: opens the seal and sends the proof with left", async () => {
  const net = network({ poll: approvedAnswer({ leftProof: PROOF }) });
  await call(handle, "/api/connection", {
    method: "POST",
    token: token(),
    body: { code: CODE, poll: POLL },
    deps: deps(net),
  });
  const res = await call(handle, "/api/disconnect", {
    method: "POST",
    token: token(),
    deps: deps(net),
  });
  assert.equal(res.status, 200);
  assert.deepEqual(net.state.left, [
    { host: "elite.sites.academorix.test", key: PK, shop: STOREFRONT, leftProof: PROOF },
  ]);
});

test("leave: a seal made for another connection or under another secret sends no proof", async () => {
  for (const leftSeal of [
    await sealLeftProof(PROOF, SECRET, { key: `pk_live_ae1_${"R".repeat(32)}`, shop: STOREFRONT }),
    await sealLeftProof(PROOF, `${SECRET}x`, { key: PK, shop: STOREFRONT }),
  ]) {
    const net = network({ metafield: stored({ leftSeal }) });
    await call(handle, "/api/disconnect", { method: "POST", token: token(), deps: deps(net) });
    assert.deepEqual(net.state.left, [
      { host: "elite.sites.academorix.test", key: PK, shop: STOREFRONT },
    ]);
  }
});

test("status: the page never sees the seal", async () => {
  const leftSeal = await sealLeftProof(PROOF, SECRET, { key: PK, shop: STOREFRONT });
  const net = network({ metafield: stored({ leftSeal }) });
  const res = await call(handle, "/api/status", { token: token(), deps: deps(net) });
  assert.equal(res.status, 200);
  const text = JSON.stringify(await res.json());
  assert.ok(!text.includes(leftSeal) && !text.includes(PROOF));
});
