#!/usr/bin/env node
/*
 * ADR 0079 decision 2 (ACA-2653 R4): the console Worker forwards `/venue` and `/venue/*` to Venue's own Worker through
 * the service binding VENUE, after the host steps and before its own page, and wraps the answer in the console's
 * headers. The match is exact (never `/venues`, `/venue-bench`, `/academy/venue`); with no binding (a preview, a
 * host the app is not wired to) the console answers as before; a WebSocket upgrade passes through untouched.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { PRODUCT_APPS } from "../../src/functions/product-apps.function.ts";
import { SECURITY_HEADERS } from "../../src/worker/hosts.ts";
import worker from "../../src/worker/index.ts";

/** A Worker behind a service binding: records every request it gets and answers `answer`. */
function binding(answer) {
  const seen = [];
  return {
    seen,
    fetch: async (req) => {
      seen.push(req);
      return typeof answer === "function" ? answer(req) : answer.clone();
    },
  };
}

/** The console's own assets: marks its answer so a test can tell who served it. */
const assets = () => ({
  fetch: async () =>
    new Response("console page", { status: 200, headers: { "Content-Type": "text/plain" } }),
});

const env = (extra = {}) => ({ APEX: "academorix.com", ASSETS: assets(), ...extra });
const call = (url, e, init) => worker.fetch(new Request(url, init), e);

test("every product app names its binding, in upper snake case, one per app", () => {
  const names = PRODUCT_APPS.map((a) => a.binding);
  for (const n of names) assert.match(n, /^[A-Z][A-Z_]*$/);
  assert.equal(new Set(names).size, names.length);
  assert.deepEqual(names, ["VENUE"]);
});

test("the console's wrangler.jsonc binds VENUE in the top level and in every env that deploys it, and in no preview", () => {
  const text = readFileSync(new URL("../../wrangler.jsonc", import.meta.url), "utf8").replace(
    /^\s*\/\/.*$/gm,
    "",
  );
  const services = [...text.matchAll(/"binding":\s*"VENUE",\s*"service":\s*"([\w-]+)"/g)].map(
    (m) => m[1],
  );
  assert.deepEqual(
    services.toSorted(),
    [
      "academorix-venue",
      "academorix-venue-dev",
      "academorix-venue-staging",
      "academorix-venue-staging-aws",
    ].toSorted(),
  );
  // A preview has no binding: the dev Venue Worker may not exist, and a missing bound Worker fails the deploy.
  const preview = text.slice(text.indexOf('"preview": {'));
  assert.doesNotMatch(preview, /"binding":\s*"VENUE"/);
});

test("/venue and everything under it goes to the Venue Worker, with the request untouched", async () => {
  for (const path of [
    "/venue",
    "/venue/",
    "/venue/wall",
    "/venue/v1/edit?space=a",
    "/venue/assets/a-1.js",
  ]) {
    const venue = binding(new Response("venue", { status: 200, headers: { "X-Own": "1" } }));
    const res = await call(`https://console.academorix.com${path}`, env({ VENUE: venue }), {
      headers: { Cookie: "amx=1", "X-Tenant-Hint": "ten_1" },
    });
    assert.equal(res.status, 200, path);
    assert.equal(await res.text(), "venue", path);
    assert.equal(res.headers.get("X-Own"), "1", path);
    assert.equal(venue.seen.length, 1, path);
    const got = venue.seen[0];
    assert.equal(new URL(got.url).pathname + new URL(got.url).search, path, path);
    assert.equal(got.headers.get("Cookie"), "amx=1", path);
  }
});

test("the answer gets the console's security headers and its app marker", async () => {
  const venue = binding(new Response("venue", { status: 200 }));
  const res = await call("https://console.academorix.com/venue/wall", env({ VENUE: venue }));
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) assert.equal(res.headers.get(k), v, k);
  assert.equal(res.headers.get("X-Academorix-App"), "console");
  assert.ok(res.headers.get("Referrer-Policy"));
});

test("an academy host and a custom domain get Venue on their own origin too", async () => {
  for (const url of [
    "https://tigers.academorix.com/venue/wall",
    "https://club.example.org/venue/wall",
    "https://staging.console.academorix.com/venue",
  ]) {
    const venue = binding(new Response("venue", { status: 200 }));
    const e = env({ VENUE: venue, APEX: url.includes("staging.") ? "" : "academorix.com" });
    const res = await call(url, e);
    assert.equal(await res.text(), "venue", url);
    assert.equal(venue.seen.length, 1, url);
    assert.equal(new URL(venue.seen[0].url).host, new URL(url).host, url);
  }
});

test("the match is exact: look-alikes and other paths stay with the console", async () => {
  for (const path of ["/venues", "/venue-bench", "/academy/venue", "/settings/venue", "/"]) {
    const venue = binding(new Response("venue", { status: 200 }));
    const res = await call(`https://console.academorix.com${path}`, env({ VENUE: venue }));
    assert.equal(await res.text(), "console page", path);
    assert.equal(venue.seen.length, 0, path);
  }
});

test("no binding: the console answers as before (a preview, a host the app is not wired to)", async () => {
  const res = await call("https://console.academorix.com/venue/wall", env());
  assert.equal(await res.text(), "console page");
});

test("a failing Venue Worker answers its own status, wrapped, and never the console's page", async () => {
  const venue = binding(new Response("nope", { status: 404 }));
  const res = await call(
    "https://console.academorix.com/venue/assets/old-1.js",
    env({ VENUE: venue }),
  );
  assert.equal(res.status, 404);
  assert.equal(await res.text(), "nope");
  assert.equal(res.headers.get("X-Academorix-App"), "console");
});

test("the API proxy and the host steps still come first", async () => {
  const venue = binding(new Response("venue", { status: 200 }));
  // The retired app. host redirects before anything is forwarded.
  const moved = await call("https://app.academorix.com/venue/wall", env({ VENUE: venue }));
  assert.equal(moved.status, 301);
  assert.equal(venue.seen.length, 0);
  // A reserved host that is not an academy never reaches Venue.
  const reserved = await call("https://crm.academorix.com/venue", env({ VENUE: venue }));
  assert.equal(reserved.status, 404);
  assert.equal(venue.seen.length, 0);
});

test("the Worker's source forwards after the custom-host step and before its own page", () => {
  const src = readFileSync(new URL("../../src/worker/index.ts", import.meta.url), "utf8");
  const own = src.indexOf("await customHostRoute(");
  const forward = src.indexOf("productAppOf(url.pathname)");
  const page = src.indexOf("return secured(await page(req, env, url)");
  assert.ok(own > 0 && forward > own && page > forward, "custom host, then forward, then page");
});
