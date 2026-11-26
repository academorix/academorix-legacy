#!/usr/bin/env node
/* ACA-2199 (threat model F-01): no emailed or texted one-time link is consumed by a plain GET, so a mail scanner,
   a link preview or a prefetch can neither spend it nor get a session. This is the inventory over EVERY public
   (`auth: false`) endpoint that answers GET: each one is classified here, with why it is safe. A new public GET
   endpoint fails this test until someone says what it does (and puts any consuming step behind a POST).

   Better Auth's own GET routes, behind `/auth/*path`, have their own inventory against the running library
   (services/platform/identity/one-time-links-better-auth.test.ts); the guard is one-time-links.ts. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/**
 * GUARDED    one-time links behind it are answered by a page on GET; only a POST consumes (tested per link type).
 * POST_ONLY  GET answers a confirmation page; only the POST changes anything (tested: GET and HEAD change nothing).
 * READ       reads (or redirects, or counts a multi-use scan); never spends a single-use link or starts a session.
 * OAUTH      a protocol callback bound to a state the signed-in browser started (or the start of one).
 * WEBHOOK    a provider's subscription handshake.
 * DEV        not found outside local development and tests (devSignInAllowed).
 */
const PUBLIC_GET = {
  "* /auth/*path": [
    "GUARDED",
    "Better Auth: magic link, email verification, delete-account (one-time-links.ts)",
  ],
  "* /marketing/confirm/:token": [
    "POST_ONLY",
    "double opt-in confirm link of a contact import (marketing/imports.ts)",
  ],
  "* /marketing/unsubscribe/:token": [
    "POST_ONLY",
    "marketing email unsubscribe (marketing.test.ts)",
  ],
  "* /people/leads/unsubscribe/:token": [
    "POST_ONLY",
    "CRM lead unsubscribe (lead-unsubscribe-link.test.ts)",
  ],
  "* /scim/v2/*path": [
    "READ",
    "SCIM with the directory's bearer token; GET reads, writes are POST/PUT/PATCH/DELETE",
  ],
  "GET /assistant/public/help/status": ["READ", "help assistant availability"],
  "GET /commerce/connect/oauth-return": ["OAUTH", "Stripe Connect onboarding return"],
  "GET /commerce/pay-links/:token": [
    "READ",
    "shows the amount due; the payment is a POST intent + signed webhook",
  ],
  "GET /dev/demo-accounts": ["DEV", "demo sign-in list"],
  "GET /dev/signup-outbox": ["DEV", "the last emailed link, for local tests"],
  "GET /signup/availability": ["READ", "whether self-serve sign-up is open"],
  "GET /signup/slug-availability": ["READ", "whether a workspace address is free"],
  "GET /config/bootstrap": ["READ", "app bootstrap; an invite token is only a branding hint"],
  "GET /feeds/:feedId/:file": ["READ", "calendar feed (multi-use, revocable)"],
  "GET /go/:code": ["READ", "short link redirect (multi-use)"],
  "GET /go/l/:code": ["READ", "marketing short link redirect, counts a scan (multi-use)"],
  "GET /health": ["READ", "health check"],
  "GET /health/deep": ["READ", "health check"],
  "GET /integrations/calendar/google/callback": ["OAUTH", "calendar connect callback, state-bound"],
  "GET /integrations/calendar/microsoft/callback": [
    "OAUTH",
    "calendar connect callback, state-bound",
  ],
  "GET /integrations/footbar/callback": ["OAUTH", "Footbar connect callback, state-bound"],
  "GET /notifications/webhooks/whatsapp": ["WEBHOOK", "Meta hub.challenge verification"],
  "GET /ops/seed-demo/runs/:runId": ["READ", "demo seed run status behind X-Seed-Key"],
  "GET /people/invites/preview/:token": [
    "READ",
    "invite preview; accepting is PUT/POST with a session",
  ],
  "GET /people/public/:tenantId/registration-options": ["READ", "public registration form options"],
  "GET /public/authority/invitations/:token": [
    "READ",
    "invitation lookup; accepting is POST with a session",
  ],
  "GET /public/marketing/l/:code": [
    "READ",
    "marketing short link lookup, counts a scan (multi-use)",
  ],
  "GET /public/shares/:token": ["READ", "shared card / report view (multi-use, revocable)"],
  "GET /public/sign-in/context": ["READ", "sign-in page branding"],
  "GET /public/sso/oidc/callback": ["OAUTH", "SSO OIDC callback, state-bound"],
  "GET /public/sso/saml/metadata/:id": ["READ", "SAML SP metadata"],
  "GET /public/sso/start": ["OAUTH", "starts SSO with a fresh state"],
  "GET /public/tenancy/slug-moves/:slug": ["READ", "old workspace address to new"],
  "GET /sites/data": ["READ", "academy website data"],
  "GET /sites/preview": ["READ", "academy website preview"],
  "GET /sites/resolve": ["READ", "academy website host lookup"],
  "GET /website/public/catalogue": ["READ", "public website catalogue"],
  "GET /website/public/promotions": ["READ", "public website promotions"],
  "GET /website/public/providers": ["READ", "public website providers"],
  "GET /website/public/redirects": ["READ", "public website redirects"],
  "GET /website/public/status": ["READ", "public website status"],
};

/** Every exposed `auth: false` endpoint that answers GET (method GET, "*", or a list with GET), as "METHOD /path". */
function publicGetEndpoints() {
  const files = execFileSync("git", ["-C", repo, "ls-files", "services/**/*.ts"], {
    encoding: "utf8",
  })
    .split("\n")
    .filter(
      (f) => f && !f.endsWith(".test.ts") && !f.endsWith(".d.ts") && !f.includes("node_modules"),
    );
  // `api(` / `api.raw(` / `api.stream…(`, comments allowed before the options object.
  const call =
    /\bapi(?:\.raw|\.streamIn|\.streamOut|\.streamInOut)?\(\s*(?:(?:\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)\s*)*\{([^{}]*)\}/g;
  const found = new Map();
  for (const f of files) {
    const src = readFileSync(join(repo, f), "utf8");
    for (const m of src.matchAll(call)) {
      const o = m[1];
      if (!/\bauth:\s*false\b/.test(o) || !/\bexpose:\s*true\b/.test(o)) continue;
      const method = (o.match(/\bmethod:\s*("[^"]*"|\[[^\]]*\])/) ?? [])[1] ?? "";
      const path = (o.match(/\bpath:\s*"([^"]*)"/) ?? [])[1] ?? "";
      if (!/"GET"|"\*"/.test(method)) continue;
      const key = `${method.startsWith("[") ? "GET" : method.replace(/"/g, "")} ${path}`;
      found.set(key, f);
    }
  }
  return found;
}

const found = publicGetEndpoints();

test("the scan finds the public GET endpoints (it is not empty)", () => {
  assert.ok(found.size >= 20, `found only ${found.size}`);
  assert.ok(found.has("* /auth/*path"), "the Better Auth mount");
});

test("every public GET endpoint is classified: nothing new consumes a link on GET unseen", () => {
  const unlisted = [...found.keys()].filter((k) => !(k in PUBLIC_GET));
  assert.deepEqual(
    unlisted,
    [],
    `classify in ci/scripts/one-time-links-inventory.test.mjs (and keep any consuming step behind a POST): ${unlisted.join(", ")}`,
  );
});

test("the inventory lists nothing that is gone", () => {
  const stale = Object.keys(PUBLIC_GET).filter((k) => !found.has(k));
  assert.deepEqual(stale, [], `remove from the inventory: ${stale.join(", ")}`);
});

test("the POST_ONLY links answer GET with a page and consume only on POST", () => {
  for (const [key, [kind]] of Object.entries(PUBLIC_GET)) {
    if (kind !== "POST_ONLY") continue;
    const file = readFileSync(join(repo, found.get(key)), "utf8");
    // Only this route's handler: from its `path:` to the next route in the file (as the DEV test does).
    const at = file.indexOf(`path: "${key.split(" ")[1]}"`);
    assert.ok(at >= 0, `${key}: route not found in ${found.get(key)}`);
    const next = file.indexOf('path: "', at + 1);
    const src = file.slice(at, next < 0 ? undefined : next);
    assert.match(
      src,
      /if \(req\.method === "GET"\) \{[\s\S]*?<form method="post">[\s\S]*?return;/,
      key,
    );
    assert.match(src, /if \(req\.method !== "POST"\) \{\s*resp\.statusCode = 405;/, key);
  }
});

test("the DEV endpoints are refused outside local development and tests", () => {
  for (const [key, [kind]] of Object.entries(PUBLIC_GET)) {
    if (kind !== "DEV") continue;
    const src = readFileSync(join(repo, found.get(key)), "utf8");
    const at = src.indexOf(`path: "${key.split(" ")[1]}"`);
    assert.match(
      src.slice(at, at + 400),
      /if \(!devSignInAllowed\(appMeta\(\)\.environment\)\)\s*throw/,
      key,
    );
  }
});

test("the Better Auth mount runs the one-time-link guard first", () => {
  const src = readFileSync(join(repo, found.get("* /auth/*path")), "utf8");
  const body = src.slice(src.indexOf('path: "/auth/*path"'));
  const guard = body.indexOf("handleOneTimeLink(");
  const handler = body.indexOf("toNodeHandler(");
  assert.ok(guard > 0 && handler > guard, "handleOneTimeLink runs before Better Auth's handler");
});
