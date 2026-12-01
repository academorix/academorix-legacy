/*
 * Webhooks: the HMAC check, the three privacy webhooks (answered 200, nothing stored) and
 * app/uninstalled (tells Academorix the shop left). Signed with a secret made locally.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";

import { handle } from "../src/index.ts";
import { sealLeftProof } from "../src/core/seal.ts";
import { verifyWebhook } from "../src/core/webhooks.ts";
import {
  API,
  PK,
  PROOF,
  SECRET,
  SHOP,
  STOREFRONT,
  call,
  env,
  network,
  webhookSignature,
} from "./helpers.mjs";

const body = JSON.stringify({ shop_id: 1, shop_domain: SHOP, customer: { id: 7 } });
const bytes = new TextEncoder().encode(body);

test("verifyWebhook accepts the signature of the exact bytes", async () => {
  assert.equal(await verifyWebhook(bytes, webhookSignature(body), SECRET), true);
});

test("verifyWebhook refuses a changed body, another secret, a bad or missing header", async () => {
  assert.equal(
    await verifyWebhook(new TextEncoder().encode(`${body} `), webhookSignature(body), SECRET),
    false,
  );
  assert.equal(
    await verifyWebhook(bytes, webhookSignature(body, randomBytes(32).toString("hex")), SECRET),
    false,
  );
  assert.equal(await verifyWebhook(bytes, "not base64 !!", SECRET), false);
  assert.equal(await verifyWebhook(bytes, "AAAA", SECRET), false);
  assert.equal(await verifyWebhook(bytes, "", SECRET), false);
  assert.equal(await verifyWebhook(bytes, null, SECRET), false);
});

for (const topic of ["customers/data_request", "customers/redact", "shop/redact"]) {
  test(`${topic}: a signed request answers 200 and nothing is called or stored`, async () => {
    const net = network();
    const res = await call(handle, "/webhooks/compliance", {
      method: "POST",
      body,
      headers: { "x-shopify-hmac-sha256": webhookSignature(body), "x-shopify-topic": topic },
      deps: { fetch: net.fetch },
    });
    assert.equal(res.status, 200);
    assert.equal(net.calls.length, 0, "no call to Shopify or Academorix");
  });
}

test("the privacy webhooks refuse an unsigned or wrongly signed request with 401", async () => {
  for (const headers of [
    {},
    { "x-shopify-hmac-sha256": webhookSignature(body, randomBytes(32).toString("hex")) },
  ]) {
    const res = await call(handle, "/webhooks/compliance", { method: "POST", body, headers });
    assert.equal(res.status, 401);
  }
});

test("the privacy webhooks answer only POST", async () => {
  const res = await call(handle, "/webhooks/compliance", { method: "GET" });
  assert.equal(res.status, 404);
});

const callback = (over = {}) => {
  const q = new URLSearchParams({
    d: SHOP,
    h: "elite.sites.academorix.test",
    k: PK,
    s: STOREFRONT,
    ...over,
  });
  return `/webhooks/uninstalled?${q}`;
};
const signed = { "x-shopify-hmac-sha256": webhookSignature(body), "x-shopify-shop-domain": SHOP };

// app/uninstalled's body is the shop resource: its `myshopify_domain` names the shop.
const shopBody = (over = {}) =>
  JSON.stringify({
    id: 1,
    name: "Shop One",
    domain: "shop.one.example",
    myshopify_domain: SHOP,
    ...over,
  });
const signedFor = (b, extra = {}) => ({ "x-shopify-hmac-sha256": webhookSignature(b), ...extra });

test("app/uninstalled: a signed body naming the right shop calls the left endpoint", async () => {
  const b = shopBody();
  const net = network();
  const res = await call(handle, callback(), {
    method: "POST",
    body: b,
    headers: signedFor(b),
    deps: { fetch: net.fetch },
  });
  assert.equal(res.status, 200);
  assert.deepEqual(net.state.left, [
    { host: "elite.sites.academorix.test", key: PK, shop: STOREFRONT },
  ]);
  assert.equal(net.calls.length, 1);
  assert.equal(net.calls[0].url, `${API}/sites/connect/left`);
});

test("app/uninstalled: the address's seal opens to the left proof, which goes with left (ACA-2625)", async () => {
  const b = shopBody();
  const net = network();
  const p = await sealLeftProof(PROOF, SECRET, { key: PK, shop: STOREFRONT });
  const res = await call(handle, callback({ p }), {
    method: "POST",
    body: b,
    headers: signedFor(b),
    deps: { fetch: net.fetch },
  });
  assert.equal(res.status, 200);
  assert.deepEqual(net.state.left, [
    { host: "elite.sites.academorix.test", key: PK, shop: STOREFRONT, leftProof: PROOF },
  ]);
});

test("app/uninstalled: a seal for another key or shop, a changed one or junk sends no proof", async () => {
  const good = await sealLeftProof(PROOF, SECRET, { key: PK, shop: STOREFRONT });
  for (const p of [
    await sealLeftProof(PROOF, SECRET, { key: `pk_live_ae1_${"R".repeat(32)}`, shop: STOREFRONT }),
    await sealLeftProof(PROOF, SECRET, { key: PK, shop: "https://other.one.example" }),
    `${good.slice(0, 40)}${good[40] === "A" ? "B" : "A"}${good.slice(41)}`,
    PROOF,
    "junk",
  ]) {
    const b = shopBody();
    const net = network();
    const res = await call(handle, callback({ p }), {
      method: "POST",
      body: b,
      headers: signedFor(b),
      deps: { fetch: net.fetch },
    });
    assert.equal(res.status, 200);
    assert.deepEqual(net.state.left, [
      { host: "elite.sites.academorix.test", key: PK, shop: STOREFRONT },
    ]);
  }
});

test("app/uninstalled: unsigned is 401 and calls nothing", async () => {
  const net = network();
  const res = await call(handle, callback(), {
    method: "POST",
    body: shopBody(),
    deps: { fetch: net.fetch },
  });
  assert.equal(res.status, 401);
  assert.equal(net.calls.length, 0);
});

test("app/uninstalled: the shop header is never trusted, only the signed body", async () => {
  // A header alone (matching the query) does nothing when the body names no shop or another one.
  for (const [b, status] of [
    [JSON.stringify({ id: 1 }), 400],
    ["not json", 400],
    [shopBody({ myshopify_domain: "shop-two.myshopify.com", domain: "x.example" }), 401],
  ]) {
    const net = network();
    const res = await call(handle, callback(), {
      method: "POST",
      body: b,
      headers: signedFor(b, { "x-shopify-shop-domain": SHOP }),
      deps: { fetch: net.fetch },
    });
    assert.equal(res.status, status, b);
    assert.equal(net.calls.length, 0, b);
  }
  // A wrong header beside a matching body and query changes nothing.
  const b = shopBody();
  const net = network();
  const res = await call(handle, callback(), {
    method: "POST",
    body: b,
    headers: signedFor(b, { "x-shopify-shop-domain": "shop-two.myshopify.com" }),
    deps: { fetch: net.fetch },
  });
  assert.equal(res.status, 200);
  assert.equal(net.state.left.length, 1);
});

test("app/uninstalled: a query for another shop than the signed body is refused", async () => {
  const b = shopBody();
  for (const d of ["shop-two.myshopify.com", "", "shop-one.example.com"]) {
    const net = network();
    const res = await call(handle, callback({ d }), {
      method: "POST",
      body: b,
      headers: signedFor(b, { "x-shopify-shop-domain": d }),
      deps: { fetch: net.fetch },
    });
    assert.equal(res.status, 401, d);
    assert.equal(net.calls.length, 0, d);
  }
});

test("app/uninstalled: a malformed address is answered 200 and ignored", async () => {
  const b = shopBody();
  for (const path of [
    callback({ k: "pk_live_ae1_short" }),
    callback({ h: "not a host" }),
    callback({ s: "http://shop.one.example" }),
  ]) {
    const net = network();
    const res = await call(handle, path, {
      method: "POST",
      body: b,
      headers: signedFor(b),
      deps: { fetch: net.fetch },
    });
    assert.equal(res.status, 200);
    assert.equal(net.calls.length, 0, path);
  }
});

test("the Worker refuses to serve without its two names and says which is missing", async () => {
  const res = await call(handle, "/webhooks/compliance", {
    method: "POST",
    body,
    headers: signed,
    e: env({ SHOPIFY_API_SECRET: "" }),
  });
  assert.equal(res.status, 503);
  const answer = await res.json();
  assert.deepEqual(answer.missing, ["SHOPIFY_API_SECRET"]);
});
