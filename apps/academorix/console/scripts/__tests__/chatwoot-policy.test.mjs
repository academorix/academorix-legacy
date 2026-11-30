#!/usr/bin/env node
/*
 * Sentinel for the Chatwoot widget gate and its allow-list (spec 046, 6.7–6.11, applied to the
 * self-hosted Chatwoot). Runs under `pnpm --filter @academorix/console test` (node:test).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { CHATWOOT_ATTRIBUTE_KEYS } from "../../../../../packages/academorix/api/src/core/platform/support.ts";
import {
  CHATWOOT_USER_KEYS,
  chatwootDisplayName,
  chatwootOrigin,
  chatwootScriptUrl,
  chatwootUser,
  isChatwootToken,
  pickChatwootAttributes,
  shouldLoadChatwoot,
} from "../../src/functions/chatwoot-policy.function.ts";

const identity = {
  baseUrl: "https://desk.figentra.com",
  websiteToken: "AbCdEf123456",
  identifier: "usr_1",
  identifierHash: "a".repeat(64),
  attributes: {
    role: "owner",
    academy_id: "ten_1",
    academy_name: "Falcons",
    plan: "pro",
    locale: "en",
  },
};
const base = {
  enabled: true,
  chatwoot: identity,
  pathname: "/dashboard",
  impersonating: false,
  signedIn: true,
};

test("the attribute allow-list is Intercom's, minus user_id (sent as the identifier)", () => {
  assert.deepEqual([...CHATWOOT_ATTRIBUTE_KEYS].sort(), [
    "academy_id",
    "academy_name",
    "locale",
    "plan",
    "role",
  ]);
});

test("pickChatwootAttributes drops every key outside the allow-list", () => {
  const out = pickChatwootAttributes(
    {
      ...identity.attributes,
      name: "Sara Haddad",
      email: "sara@example.com",
      athlete_name: "Omar",
      message: "free text about a child",
      plan: null,
    },
    CHATWOOT_ATTRIBUTE_KEYS,
  );
  assert.deepEqual(Object.keys(out).sort(), ["academy_id", "academy_name", "locale", "role"]);
});

test("setUser carries the HMAC and a role · academy name only, never a person's name", () => {
  const user = chatwootUser({ ...identity, attributes: { ...identity.attributes, name: "Sara" } });
  assert.deepEqual(Object.keys(user).sort(), [...CHATWOOT_USER_KEYS].sort());
  assert.equal(user.identifier_hash, identity.identifierHash);
  assert.equal(user.name, "owner · Falcons");
  assert.equal(chatwootDisplayName(null), "Academorix member");
});

test("loads only when the server says so, off sensitive routes, never impersonating", () => {
  assert.equal(shouldLoadChatwoot(base), true);
  assert.equal(shouldLoadChatwoot({ ...base, enabled: false }), false);
  assert.equal(shouldLoadChatwoot({ ...base, impersonating: true }), false);
  assert.equal(shouldLoadChatwoot({ ...base, signedIn: false }), false);
  assert.equal(shouldLoadChatwoot({ ...base, chatwoot: null }), false);
  for (const p of ["/health/medical", "/health/safeguarding/x", "/settings/audit"])
    assert.equal(shouldLoadChatwoot({ ...base, pathname: p }), false, p);
});

test("only an https origin, a token-shaped token and a hex HMAC reach the SDK", () => {
  const with_ = (c) => shouldLoadChatwoot({ ...base, chatwoot: { ...identity, ...c } });
  assert.equal(with_({ baseUrl: "http://desk.figentra.com" }), false);
  assert.equal(with_({ baseUrl: "https://desk.figentra.com/x?y" }), false);
  assert.equal(with_({ baseUrl: "javascript:alert(1)" }), false);
  // Pinned: an operator-chosen host never becomes a script source.
  assert.equal(with_({ baseUrl: "https://chat.example.com" }), false);
  assert.equal(with_({ baseUrl: "https://desk.figentra.com.evil.example" }), false);
  assert.equal(with_({ baseUrl: "https://support.staging.academorix.online" }), false);
  assert.equal(with_({ baseUrl: "https://support.academorix.com" }), false);
  assert.equal(with_({ baseUrl: "https://desk.figentra.com" }), true);
  assert.equal(with_({ websiteToken: "bad token<script>" }), false);
  assert.equal(with_({ identifierHash: "not-a-hash" }), false);
  assert.equal(chatwootOrigin("https://desk.figentra.com/"), "https://desk.figentra.com");
  assert.equal(isChatwootToken("short"), false);
  assert.equal(
    chatwootScriptUrl("https://desk.figentra.com"),
    "https://desk.figentra.com/packs/js/sdk.js",
  );
});

test("the widget is never bundled: the console loads the SDK from the Chatwoot server", () => {
  const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
  const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
  assert.equal(
    deps.some((d) => d.includes("chatwoot")),
    false,
  );
  const src = readFileSync(
    new URL("../../src/functions/chatwoot.function.ts", import.meta.url),
    "utf8",
  );
  assert.match(src, /chatwootScriptUrl\(origin\)/);
});
