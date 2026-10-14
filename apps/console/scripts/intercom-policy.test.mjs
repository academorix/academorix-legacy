#!/usr/bin/env node
/*
 * Sentinel for the Intercom allow-list and the sensitive-route gate (spec 046, 6.7–6.11).
 * The console has no test runner of its own; Node 24 runs the TS modules directly (type
 * stripping), so this uses `node:test`:
 *
 *   node --test scripts/*.test.mjs    (= `pnpm --filter @academorix/console test`)
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { INTERCOM_ATTRIBUTE_KEYS } from "../../../packages/academorix/api/src/support.ts";
import {
  INTERCOM_SETTING_KEYS,
  SENSITIVE_ROUTES,
  intercomApiBase,
  intercomBootSettings,
  isSensitiveRoute,
  pickIntercomAttributes,
  shouldLoadIntercom,
} from "../src/lib/intercom-policy.ts";

const ALLOWED = new Set([...INTERCOM_ATTRIBUTE_KEYS, ...INTERCOM_SETTING_KEYS]);

/** The contract's allow-list — a new key must be a deliberate, reviewed change here too. */
test("the attribute allow-list is exactly the reviewed six", () => {
  assert.deepEqual([...INTERCOM_ATTRIBUTE_KEYS].sort(), [
    "academy_id",
    "academy_name",
    "locale",
    "plan",
    "role",
    "user_id",
  ]);
});

test("pickIntercomAttributes drops every key outside the allow-list", () => {
  const leaky = {
    user_id: "usr_1",
    role: "owner",
    academy_id: "ten_1",
    academy_name: "Falcons",
    plan: "pro",
    locale: "en",
    name: "Sara Haddad",
    email: "sara@example.com",
    athlete_name: "Omar",
    guardian_name: "Laila",
    message: "free text about a child",
    phone: "+973 0000",
    custom_attributes: { anything: "x" },
  };
  const out = pickIntercomAttributes(leaky, INTERCOM_ATTRIBUTE_KEYS);
  for (const key of Object.keys(out)) assert.ok(ALLOWED.has(key), `unexpected key "${key}"`);
  assert.deepEqual(Object.keys(out).sort(), [...INTERCOM_ATTRIBUTE_KEYS].sort());
});

test("non-string and empty values are dropped", () => {
  const out = pickIntercomAttributes(
    { user_id: "usr_1", plan: null, role: 7, locale: "" },
    INTERCOM_ATTRIBUTE_KEYS,
  );
  assert.deepEqual(out, { user_id: "usr_1" });
});

test("the boot payload carries app_id + intercom_user_jwt + api_base", () => {
  const settings = intercomBootSettings(
    {
      appId: "abc123",
      intercomUserJwt: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.test",
      region: "eu",
      attributes: { user_id: "usr_1", role: "admin" },
    },
    INTERCOM_ATTRIBUTE_KEYS,
  );
  assert.equal(settings.app_id, "abc123");
  assert.equal(settings.intercom_user_jwt, "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.test");
  assert.equal(settings.api_base, "https://api-iam.eu.intercom.io");
});

test("api_base follows the region", () => {
  assert.equal(intercomApiBase("eu"), "https://api-iam.eu.intercom.io");
  assert.equal(intercomApiBase("au"), "https://api-iam.au.intercom.io");
  assert.equal(intercomApiBase("us"), "https://api-iam.intercom.io");
});

test("medical, safeguarding and audit routes are sensitive (segment-aware)", () => {
  for (const p of [
    "/health/medical",
    "/health/medical/ath_1",
    "/health/safeguarding",
    "/health/safeguarding/case_1",
    "/health/incidents/inc_1/clearance",
    "/settings/audit",
    "/settings/audit?reveal=1",
  ])
    assert.ok(isSensitiveRoute(p), p);
  for (const p of ["/", "/people/athletes", "/health/medicalx", "/settings", "/settings/general"])
    assert.ok(!isSensitiveRoute(p), p);
});

const base = {
  enabled: true,
  appId: "abc123",
  intercomUserJwt: "jwt",
  pathname: "/people/athletes",
  impersonating: false,
  signedIn: true,
};

test("the Messenger unloads on every sensitive route", () => {
  assert.ok(shouldLoadIntercom(base));
  for (const p of SENSITIVE_ROUTES)
    assert.equal(shouldLoadIntercom({ ...base, pathname: `${p}/x` }), false, p);
});

test("the Messenger never loads while impersonating, signed out, or switched off", () => {
  assert.equal(shouldLoadIntercom({ ...base, impersonating: true }), false);
  assert.equal(shouldLoadIntercom({ ...base, signedIn: false }), false);
  assert.equal(shouldLoadIntercom({ ...base, enabled: false }), false);
  assert.equal(shouldLoadIntercom({ ...base, intercomUserJwt: null }), false);
  assert.equal(shouldLoadIntercom({ ...base, appId: "x/../evil" }), false);
});

test("the console's loader boots only through intercomBootSettings + the contract list", () => {
  const src = readFileSync(new URL("../src/lib/intercom.ts", import.meta.url), "utf8");
  assert.match(src, /intercomBootSettings\(identity, INTERCOM_ATTRIBUTE_KEYS\)/);
  // Every boot / update call passes the filtered settings object, never the raw identity.
  for (const m of src.matchAll(/Intercom\("(boot|update)",\s*([^)]+)\)/g))
    assert.equal(m[2].trim(), "settings", m[0]);
});
