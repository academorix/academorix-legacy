#!/usr/bin/env node
/* ACA-2952 v2 (CTO 1 Dec 2026, adversarial verify of u5): a credential that moved out of an API path
 * into a request BODY must not land in the request's trace instead. Encore keeps an endpoint's
 * request and response payloads in its traces unless the endpoint is `sensitive: true`, so every
 * endpoint that takes one of the moved tokens (the body form and its legacy path form alike) must
 * say `sensitive: true`. The v2 verify found two that did not (the family invite preview and the
 * push device revoke); this pins all of them. A new endpoint for one of these flows is added here. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "..");

/** [service file, method, path]: each endpoint that carries a moved token (ACA-2952 u5). */
export const CREDENTIAL_ENDPOINTS = [
  // R1: the family invite preview.
  [
    "services/academorix/people/src/modules/family_invites/actions/invites.action.ts",
    "POST",
    "/people/invites/preview",
  ],
  [
    "services/academorix/people/src/modules/family_invites/actions/invites.action.ts",
    "GET",
    "/people/invites/preview/:token",
  ],
  // G5: a push device's token.
  [
    "services/platform/notifications/src/modules/notifications/actions/api.action.ts",
    "POST",
    "/notifications/push-devices/revoke",
  ],
  [
    "services/platform/notifications/src/modules/notifications/actions/api.action.ts",
    "DELETE",
    "/notifications/push-devices/:token",
  ],
  // The pay link.
  [
    "services/pay/commerce/src/modules/commerce/actions/pay-links.action.ts",
    "POST",
    "/commerce/pay-links/view",
  ],
  [
    "services/pay/commerce/src/modules/commerce/actions/pay-links.action.ts",
    "GET",
    "/commerce/pay-links/:token",
  ],
  [
    "services/pay/commerce/src/modules/commerce/actions/pay-links.action.ts",
    "POST",
    "/commerce/pay-links/intent",
  ],
  [
    "services/pay/commerce/src/modules/commerce/actions/pay-links.action.ts",
    "POST",
    "/commerce/pay-links/:token/intent",
  ],
  // The live score link.
  [
    "services/competitions/competition/src/modules/competition/actions/scoreboard-links.ts",
    "POST",
    "/public/scoreboard",
  ],
  // The Oversight (authority) invitation.
  [
    "services/id/identity/src/modules/identity/actions/authority-members.action.ts",
    "POST",
    "/public/authority/invitations/lookup",
  ],
  [
    "services/id/identity/src/modules/identity/actions/authority-members.action.ts",
    "GET",
    "/public/authority/invitations/:token",
  ],
];

/** Every `api({ … })` options object of a source file (they hold no nested braces). */
export function endpointOptions(source) {
  return [...source.matchAll(/\bapi\(\s*(\{[^{}]*\})/g)].map((m) => {
    const block = m[1];
    const str = (key) => new RegExp(`\\b${key}:\\s*"([^"]*)"`).exec(block)?.[1] ?? null;
    return {
      method: str("method"),
      path: str("path"),
      sensitive: /\bsensitive:\s*true\b/.test(block),
    };
  });
}

test("the parser reads method, path and sensitive from an options object", () => {
  const src = `export const a = api(
  { expose: true, auth: false, method: "POST", path: "/x/y", sensitive: true },
  async () => ({}),
);
export const b = api(
  {
    expose: true,
    method: "GET",
    path: "/x/:token",
    tags: ["t"],
  },
  async () => ({}),
);`;
  assert.deepEqual(endpointOptions(src), [
    { method: "POST", path: "/x/y", sensitive: true },
    { method: "GET", path: "/x/:token", sensitive: false },
  ]);
});

for (const [file, method, path] of CREDENTIAL_ENDPOINTS)
  test(`${method} ${path} is sensitive (its token stays out of traces)`, () => {
    const found = endpointOptions(readFileSync(join(repo, file), "utf8")).filter(
      (e) => e.method === method && e.path === path,
    );
    assert.equal(found.length, 1, `${file}: ${method} ${path} declared once`);
    assert.equal(found[0].sensitive, true, `${file}: ${method} ${path} needs sensitive: true`);
  });
