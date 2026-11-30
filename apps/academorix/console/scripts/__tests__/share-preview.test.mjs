#!/usr/bin/env node
/*
 * Backlog 11.2: console-bound invite, QR, pay and sign links land in the console SPA (academy
 * family invites are `/join/<token>` on apps/academorix/landing, covered by its join-route test). Crawlers and chat
 * apps fetch that URL without running JS, so what they see is the static shell in index.html.
 * It must stay the academy-neutral brand card: generic title, noindex, no per-link content,
 * and no Worker that rewrites the HTML per request (which could leak a child's name, an
 * amount or a document title into og:*).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
const wrangler = readFileSync(new URL("../../wrangler.jsonc", import.meta.url), "utf8");
const metas = [...html.matchAll(/<meta\s+[^>]*>/g)].map((m) => m[0]);
const content = (key) =>
  metas.filter((m) => m.includes(`"${key}"`)).map((m) => /content="([^"]*)"/.exec(m)?.[1] ?? "");

test("console shell is noindex", () => {
  assert.deepEqual(content("robots"), ["noindex, nofollow"]);
});

test("preview title and description are the generic brand card", () => {
  for (const key of ["og:title", "twitter:title"])
    assert.deepEqual(content(key), ["Academorix Console"]);
  for (const key of ["og:description", "twitter:description", "description"])
    assert.deepEqual(content(key), ["The Academorix academy console."]);
});

test("preview image is a static asset, not a per-link endpoint", () => {
  for (const key of ["og:image", "twitter:image"]) assert.deepEqual(content(key), ["/og.png"]);
});

test("no template placeholders in the shell", () => {
  assert.equal(/\{\{|%[A-Z_]+%|\$\{/.test(metas.join("\n")), false);
});

test("the console Worker rewrites only fixed per-route meta, never per-link data", () => {
  const config = wrangler.replace(/\/\/.*$/gm, "");
  assert.equal(/"main"\s*:\s*"src\/worker\/index.ts"/.test(config), true);
  const worker = readFileSync(new URL("../../src/worker/index.ts", import.meta.url), "utf8");
  assert.equal(/searchParams|\.search\b|\.hash\b/.test(worker), false);
});

test("no console route is indexable on any host, and robots.txt disallows everything", async () => {
  const worker = readFileSync(new URL("../../src/worker/index.ts", import.meta.url), "utf8");
  // The Worker never writes an indexable robots value, whatever the host or route.
  assert.equal(/index, follow/.test(worker.replace(/noindex, nofollow/g, "")), false);
  assert.equal(/\bindex: true\b/.test(worker), false);
  const { PUBLIC_META } = await import("../../src/worker/index.ts");
  for (const route of ["/sign-in", "/sign-up"]) {
    assert.ok(PUBLIC_META[route], route);
    assert.equal("index" in PUBLIC_META[route], false, route);
  }
  for (const app of ["../..", "../../../ops"]) {
    const robots = readFileSync(new URL(`${app}/public/robots.txt`, import.meta.url), "utf8");
    const rules = robots.split("\n").filter((l) => l.trim() && !l.startsWith("#"));
    assert.deepEqual(rules, ["User-agent: *", "Disallow: /"], app);
  }
});

test("every console and operator answer carries X-Robots-Tag: noindex (review C4)", async () => {
  const { SECURITY_HEADERS } = await import("../../src/worker/hosts.ts");
  assert.equal(SECURITY_HEADERS["X-Robots-Tag"], "noindex, nofollow");
  // The Worker stamps SECURITY_HEADERS on every response it returns (pages, redirects, assets).
  const worker = readFileSync(new URL("../../src/worker/index.ts", import.meta.url), "utf8");
  assert.match(
    worker,
    /for \(const \[k, v\] of Object\.entries\(SECURITY_HEADERS\)\) out\.headers\.set\(k, v\)/,
  );
  // The operator app's pages are static assets: the header comes from public/_headers.
  const headers = readFileSync(new URL("../../../ops/public/_headers", import.meta.url), "utf8");
  assert.match(headers, /^\/\*\n  X-Robots-Tag: noindex, nofollow$/m);
});
