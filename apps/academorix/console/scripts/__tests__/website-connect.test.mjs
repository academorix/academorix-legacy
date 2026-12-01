#!/usr/bin/env node
/*
 * Connecting a WordPress plugin or a Shopify app, the console's side (wave 10; boards
 * EmbedWordPress, EmbedShopify, EmbedUsage; apps/academorix/docs/src/internal/integrations/connect-contract.md): the approval
 * address a sign-in may return to, the page's states, and which cards each screen draws.
 * Part of `pnpm test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  BY_HAND_STEPS,
  CONNECT_NEXT,
  INSTALL_STEPS,
  approvalView,
  connectCards,
  connectCodeFrom,
  connectsByItself,
  connectPath,
  connectPlatformFrom,
  connectionsByPlatform,
  isolated,
  shopHost,
} from "../../src/components/website/widgets/connect-model.ts";

const CODE = "kJ3_aZ9-Qw8Rt5Yu2Io1Pm4Ln7Bv6Cx0Dz3Fg8Hj1Kl"; // 43 base64url characters
assert.equal(CODE.length, 43);

const preview = (over = {}) => ({
  platform: "wordpress",
  shop: "https://www.elitesports.example",
  state: "pending",
  expiresAt: "2026-11-16T10:30:00.000Z",
  academyName: "Elite Sports Academy",
  keyName: "WordPress site",
  alreadyConnected: false,
  backTo: null,
  canManage: true,
  ...over,
});

const connection = (over = {}) => ({
  keyId: "wk_AAAAAAAAAAAA",
  keyName: "WordPress site",
  keyPrefix: "pk_live_ae1_7Gq2",
  platform: "wordpress",
  shop: "https://www.elitesports.example",
  approvedByName: "Mariam Saleh",
  approvedById: "usr_x",
  approvedAt: "2026-11-14T07:20:00.000Z",
  shopLeftAt: null,
  ending: false,
  ...over,
});

test("a sign-in may return to the approval address and nothing wider", () => {
  // ACA-2952: the code is held since boot (its fragment), never in the sign-in's next.
  assert.ok(CONNECT_NEXT.test("/connect/wordpress"));
  assert.ok(CONNECT_NEXT.test("/connect/shopify"));
  for (const bad of [
    `/connect/wordpress?code=${CODE}`,
    `/connect/shopify?code=${CODE}`,
    `/connect/wix?code=${CODE}`,
    `/connect/wordpress?code=${CODE.slice(1)}`,
    `/connect/wordpress?code=${CODE}x`,
    `/connect/wordpress?code=${CODE}&next=//evil.example`,
    `/connect/wordpress/extra?code=${CODE}`,
    `//connect/wordpress?code=${CODE}`,
    `https://evil.example/connect/wordpress?code=${CODE}`,
    `/connect/wordpress?code=${CODE.slice(0, 42)}/`,
    "/connect/wix",
    "/connect/wordpress/",
  ])
    assert.equal(CONNECT_NEXT.test(bad), false, bad);
  assert.equal(connectPath("shopify", CODE), "/connect/shopify");
  assert.ok(CONNECT_NEXT.test(connectPath("wordpress", CODE)));
});

test("the code is read from the address only when it is a code", () => {
  assert.equal(connectCodeFrom(`?code=${CODE}`), CODE);
  assert.equal(connectCodeFrom(`?x=1&code=${CODE}`), CODE);
  for (const bad of ["", "?code=", "?code=short", `?code=${CODE}x`, "?other=1"])
    assert.equal(connectCodeFrom(bad), null, bad);
  assert.equal(connectPlatformFrom("wordpress"), "wordpress");
  assert.equal(connectPlatformFrom("shopify"), "shopify");
  assert.equal(connectPlatformFrom("wix"), null);
  assert.equal(connectPlatformFrom(undefined), null);
});

test("the page asks only while the request is open and this person may say yes", () => {
  assert.equal(approvalView(preview()), "ask");
  assert.equal(approvalView(preview({ canManage: false })), "denied");
  assert.equal(approvalView(preview({ state: "expired" })), "expired");
  assert.equal(approvalView(preview({ state: "declined" })), "declined");
  assert.equal(approvalView(preview({ state: "approved", alreadyConnected: true })), "done");
  assert.equal(approvalView(preview({ state: "approved", alreadyConnected: false })), "closed");
  // An ended request never asks, even for an admin.
  assert.equal(approvalView(preview({ state: "expired", canManage: true })), "expired");
});

test("an address in a sentence has no scheme and is isolated from the language around it", () => {
  assert.equal(shopHost("https://www.elitesports.example"), "www.elitesports.example");
  assert.equal(isolated("shop.example"), "⁨shop.example⁩");
});

test("Usage draws both platforms; Keys only what is connected; oldest first", () => {
  const wp = connection();
  const shop = connection({
    keyId: "wk_BBBBBBBBBBBB",
    platform: "shopify",
    keyName: "Shop",
    shop: "https://shop.elitesports.example",
    approvedAt: "2026-11-13T18:40:00.000Z",
  });
  const second = connection({
    keyId: "wk_CCCCCCCCCCCC",
    shop: "https://blog.elitesports.example",
    approvedAt: "2026-11-12T09:05:00.000Z",
  });
  assert.deepEqual(
    connectCards([], "usage").map((c) => [c.platform, c.connected.length]),
    [
      ["wordpress", 0],
      ["shopify", 0],
    ],
  );
  assert.deepEqual(connectCards([], "keys"), []);
  assert.deepEqual(
    connectCards([wp, shop, second], "keys").map((c) => [
      c.platform,
      c.connected.map((x) => x.keyId),
    ]),
    [
      ["wordpress", ["wk_CCCCCCCCCCCC", "wk_AAAAAAAAAAAA"]],
      ["shopify", ["wk_BBBBBBBBBBBB"]],
    ],
  );
  assert.deepEqual(
    connectCards([shop], "keys").map((c) => c.platform),
    ["shopify"],
  );
  assert.equal(connectionsByPlatform([wp, shop]).wordpress.length, 1);
});

test("each platform has its install steps, ending where the plugin asks an admin", () => {
  assert.deepEqual(Object.keys(INSTALL_STEPS).sort(), ["shopify", "wordpress"]);
  for (const steps of Object.values(INSTALL_STEPS)) {
    // An admin says yes in the console: WordPress's plugin step is "allow", the Shopify app's is "approve".
    assert.ok(steps.includes("allow") || steps.includes("approve"));
    assert.equal(new Set(steps).size, steps.length);
  }
});

test("Shopify connects by itself like WordPress: install the app, open it, Connect, an admin says yes", () => {
  // The embedded app (packages/integrations/shopify/academorix-app) starts the same connection the plugin does.
  assert.deepEqual(INSTALL_STEPS.shopify, ["install", "open", "connect", "approve", "block"]);
  assert.equal(connectsByItself("shopify"), true);
  assert.equal(connectsByItself("wordpress"), true);
});

test("Shopify keeps the by-hand steps as the fallback; WordPress has none", () => {
  // Theme editor, paste the site address and key into the block, then the shop's address under Allowed sites.
  assert.deepEqual(BY_HAND_STEPS.shopify, ["online", "customize", "add", "paste", "allow"]);
  assert.deepEqual(BY_HAND_STEPS.wordpress, []);
  assert.equal(new Set(BY_HAND_STEPS.shopify).size, BY_HAND_STEPS.shopify.length);
});

test("the Install steps dialog offers the app route first and the by-hand route second", () => {
  const src = readFileSync(
    new URL("../../src/components/website/widgets/connect-cards.tsx", import.meta.url),
    "utf8",
  );
  const first = src.indexOf('words="steps"');
  const second = src.indexOf('words="byHand"');
  assert.ok(first > 0 && second > first, "app steps come before the by-hand section");
  assert.ok(src.includes("connect.byHand.title"), "the by-hand section has its own heading");
  assert.ok(src.includes("connect.endingShopify"), "a rotated key says what to do in the app");
  assert.ok(
    !/no Connect button|no server to start/.test(src),
    "the old no-Connect comment is gone",
  );
});
