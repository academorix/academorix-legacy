#!/usr/bin/env node
/* ACA-2990 F21: the older `?token=` links to the API's one-time links, kept for 30 days after the app release
 * (url-credentials-allowlist.json, class `legacy`), must stay out of Encore's traces. Encore keeps an endpoint's
 * request and response in its traces unless the endpoint says `sensitive: true`; every older token form is read
 * by ONE of these services, so each is pinned here, against the service source (so a stale inventory cannot hide a
 * dropped flag) and the inventory alike:
 *
 *   - the raw Better Auth mount `/auth/*path`, which answers every older emailed link (`/auth/verify-email?token=`,
 *     `/auth/magic-link/verify?token=`, `/auth/delete-user/callback?token=`, `/auth/reset-password?token=`) with
 *     ONE redirect to the fragment form;
 *   - the typed legacy path forms (family invite preview, pay link, Oversight invitation, push device revoke) are
 *     pinned by sensitive-credential-fields.test.mjs ("the u5 moved-token endpoints").
 *
 * A new `legacy` allow-list entry under services/ must be added to LEGACY_SERVICE_FILES with the pin that covers it.
 * What no test here can prove is what Encore's raw-request trace records of a URL: that is checked in a staging
 * trace (docs: apps/academorix/docs/src/internal/standards/security.md, "Legacy links and traces"). */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..", "..", "..", "..", "..");
const read = (p) => readFileSync(join(root, p), "utf8");

const AUTH_MOUNT = "services/id/identity/src/modules/identity/actions/api.action.ts";
const ONE_TIME_LINKS =
  "services/id/identity/src/modules/identity/functions/one-time-links.function.ts";

/** Every `api.raw({ … })` / `api({ … })` options object of a source file (they hold no nested braces). */
function endpointOptions(source) {
  return [...source.matchAll(/\bapi(?:\.raw)?\(\s*(\{[^{}]*\})/g)].map((m) => {
    const block = m[1];
    const str = (key) => new RegExp(`\\b${key}:\\s*"([^"]*)"`).exec(block)?.[1] ?? null;
    return {
      method: str("method"),
      path: str("path"),
      sensitive: /\bsensitive:\s*true\b/.test(block),
    };
  });
}

test("the Better Auth mount, which answers every older ?token= link, is sensitive (F21)", () => {
  const declared = endpointOptions(read(AUTH_MOUNT)).filter(
    (e) => e.method === "*" && e.path === "/auth/*path",
  );
  assert.equal(declared.length, 1, "declared once");
  assert.equal(declared[0].sensitive, true, "/auth/*path needs sensitive: true");
  const inventory = JSON.parse(read("apps/e2e/src/__tests__/api/inventory.json"));
  const listed = inventory.endpoints.filter((e) => e.path === "/auth/*path");
  assert.equal(listed.length, 1, "in the inventory once");
  assert.equal(listed[0].sensitive, true, "sensitive in the inventory");
  assert.ok(String(listed[0].source).startsWith(`${AUTH_MOUNT}:`));
});

test("the older-link redirect answers no-store and no-referrer and logs nothing (F21)", () => {
  const src = read(ONE_TIME_LINKS);
  const headers = /LEGACY_REDIRECT_HEADERS[^=]*=\s*\{[^}]*\}/s.exec(src)?.[0] ?? "";
  assert.match(headers, /no-store/i, "LEGACY_REDIRECT_HEADERS says no-store");
  assert.match(headers, /no-referrer/i, "LEGACY_REDIRECT_HEADERS says no-referrer");
  // The file never imports a logger or prints: a value in a log line is a leak of its own.
  assert.equal(/from "encore\.dev\/log"/.test(src), false, "no encore.dev/log import");
  assert.equal(/\bconsole\.(log|info|warn|error)\(/.test(src), false, "no console output");
  // The legacy GET is answered before Better Auth sees it, with the value only in `location`.
  assert.match(src, /url\.searchParams\.has\("token"\)/);
});

/** Each `legacy` allow-list entry under services/ and the pin that covers its endpoints. */
const LEGACY_SERVICE_FILES = {
  "services/academorix/people/src/modules/family_invites/actions/invites.action.ts":
    "sensitive-credential-fields.test.mjs (u5 moved-token endpoints)",
  "services/pay/commerce/src/modules/commerce/actions/pay-links.action.ts":
    "sensitive-credential-fields.test.mjs (u5 moved-token endpoints)",
  "services/id/identity/src/modules/identity/actions/authority-members.action.ts":
    "sensitive-credential-fields.test.mjs (u5 moved-token endpoints)",
  "services/platform/notifications/src/modules/notifications/actions/api.action.ts":
    "sensitive-credential-fields.test.mjs (u5 moved-token endpoints)",
  "services/id/identity/src/modules/identity/services/better-auth.service.ts":
    "this file: the /auth/*path mount",
  "services/id/identity/src/modules/identity/services/mailer.service.ts":
    "this file: the /auth/*path mount",
  "services/id/identity/src/modules/identity/functions/one-time-links.function.ts":
    "this file: the /auth/*path mount",
  "services/id/identity/src/modules/identity/actions/password-policy.action.ts":
    "this file: the /auth/*path mount (a Better Auth hook)",
  "services/id/identity/src/modules/identity/services/unproven-access.service.ts":
    "this file: the /auth/*path mount (a Better Auth hook)",
};

test("every legacy token site under services/ is covered by a pin (F21)", () => {
  const allow = JSON.parse(
    read("packages/academorix/cli/src/core/scripts/check/url-credentials-allowlist.json"),
  );
  const legacy = allow.entries
    .filter((e) => e.class === "legacy" && e.file.startsWith("services/"))
    .map((e) => e.file);
  assert.ok(legacy.length > 0, "the allow-list has legacy service entries");
  for (const file of new Set(legacy))
    assert.ok(
      LEGACY_SERVICE_FILES[file],
      `${file} is a legacy token site: pin its endpoints as sensitive and list it in LEGACY_SERVICE_FILES`,
    );
});
