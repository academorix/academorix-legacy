/*
 * Session-token verification: the HS256 JWT App Bridge gives the page. Signed here with a secret
 * made locally for the run (helpers.mjs), never a real one.
 *
 *   node --test __tests__/    (from packages/shared/integrations/shopify/academorix-app)
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";

import { bearerToken, verifySessionToken } from "../src/core/jwt.ts";
import { API_KEY, NOW, SECRET, SHOP, claims, sign } from "./helpers.mjs";

const verify = (token, over = {}) =>
  verifySessionToken(token, { secret: SECRET, apiKey: API_KEY, now: NOW, ...over });
const refused = (token, code, over) =>
  assert.rejects(verify(token, over), (e) => e.name === "SessionTokenError" && e.code === code);

test("a good token gives the shop from dest", async () => {
  const c = await verify(sign());
  assert.equal(c.shop, SHOP);
  assert.equal(c.aud, API_KEY);
  assert.equal(c.sub, "42");
});

test("a token signed with another secret is refused", async () => {
  await refused(sign(claims(), { secret: randomBytes(32).toString("hex") }), "signature");
});

test("a changed payload no longer matches its signature", async () => {
  const [h, , s] = sign().split(".");
  const forged = Buffer.from(
    JSON.stringify(claims({ dest: "https://other-shop.myshopify.com" })),
  ).toString("base64url");
  await refused(`${h}.${forged}.${s}`, "signature");
});

test("only HS256: none and other algorithms are refused", async () => {
  await refused(sign(claims(), { header: { alg: "none", typ: "JWT" } }), "algorithm");
  await refused(sign(claims(), { header: { alg: "HS512", typ: "JWT" } }), "algorithm");
  await refused(sign(claims(), { header: { alg: "RS256", typ: "JWT" } }), "algorithm");
  await refused(
    `${Buffer.from('{"alg":"none"}').toString("base64url")}.${Buffer.from("{}").toString("base64url")}.`,
    "malformed",
  );
});

test("exp: an ended token is refused, a few seconds of clock difference are allowed", async () => {
  const s = Math.floor(NOW / 1000);
  await refused(sign(claims({ exp: s - 60 })), "expired");
  await refused(sign(claims({ exp: s - 10 })), "expired");
  await verify(sign(claims({ exp: s - 5 })));
  await refused(sign(claims({ exp: s - 5 })), "expired", { leewaySeconds: 0 });
});

test("nbf: a token not yet valid is refused", async () => {
  const s = Math.floor(NOW / 1000);
  await refused(sign(claims({ nbf: s + 60 })), "not_yet_valid");
  await verify(sign(claims({ nbf: s + 5 })));
});

test("exp and nbf must be numbers", async () => {
  await refused(sign(claims({ exp: "tomorrow" })), "malformed");
  const { nbf: _nbf, ...noNbf } = claims();
  await refused(sign(noNbf), "malformed");
});

test("aud must be this app's client id", async () => {
  await refused(sign(claims({ aud: "someone-else" })), "audience");
  await refused(sign(claims({ aud: undefined })), "audience");
  await refused(sign(claims({ aud: [API_KEY] })), "audience");
});

test("dest must be a shop's own myshopify.com address over https", async () => {
  await refused(sign(claims({ dest: "http://shop-one.myshopify.com" })), "destination");
  await refused(sign(claims({ dest: "https://shop-one.example.com" })), "destination");
  await refused(sign(claims({ dest: "https://evil-myshopify.com" })), "destination");
  await refused(sign(claims({ dest: "https://myshopify.com.evil.example" })), "destination");
  await refused(sign(claims({ dest: "https://admin.shopify.com" })), "destination");
  await refused(sign(claims({ dest: "https://user@shop-one.myshopify.com" })), "destination");
  await refused(sign(claims({ dest: undefined })), "destination");
  // Look-alikes, other case, port and path tricks, and values that are not an address at all.
  await refused(sign(claims({ dest: `https://${SHOP}.attacker.example` })), "destination");
  await refused(
    sign(claims({ dest: "https://evil.myshopify.com.attacker.example" })),
    "destination",
  );
  await refused(sign(claims({ dest: "https://SHOP-ONE.myshopify.com" })), "destination");
  await refused(sign(claims({ dest: `https://${SHOP}:8443` })), "destination");
  await refused(sign(claims({ dest: `https://${SHOP}/admin` })), "destination");
  await refused(sign(claims({ dest: `https://${SHOP}/` })), "destination");
  await refused(sign(claims({ dest: `https://${SHOP}?x=1` })), "destination");
  await refused(sign(claims({ dest: "" })), "destination");
  await refused(sign(claims({ dest: null })), "destination");
  await refused(sign(claims({ dest: 42 })), "destination");
  await refused(sign(claims({ dest: "not an address" })), "destination");
});

test("iss must be a Shopify host, and on a shop's address it names the same shop", async () => {
  await refused(sign(claims({ iss: "https://shop-one.example.com/admin" })), "issuer");
  await refused(sign(claims({ iss: "https://shopify.com.evil.example/admin" })), "issuer");
  await refused(sign(claims({ iss: "https://shop-two.myshopify.com/admin" })), "issuer");
  await refused(sign(claims({ iss: "http://shop-one.myshopify.com/admin" })), "issuer");
  await refused(sign(claims({ iss: undefined })), "issuer");
  // Shopify's own admin host is a Shopify host.
  await verify(sign(claims({ iss: "https://admin.shopify.com/store/shop-one" })));
});

test("a token with the wrong shape is malformed", async () => {
  await refused("", "malformed");
  await refused("a.b", "malformed");
  await refused("a.b.c.d", "malformed");
  await refused("..", "malformed");
  await refused("###.###.###", "malformed");
});

test("bearerToken reads only a well-formed Authorization header", () => {
  const t = sign();
  assert.equal(bearerToken(`Bearer ${t}`), t);
  assert.equal(bearerToken(`bearer ${t}`), null);
  assert.equal(bearerToken(t), null);
  assert.equal(bearerToken("Bearer a.b"), null);
  assert.equal(bearerToken(null), null);
});
