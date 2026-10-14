#!/usr/bin/env node
/*
 * Spec 049: workspace hint from the URL host / query.
 *   node --test scripts/*.test.mjs    (= `pnpm --filter @academorix/console test`)
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { CONSOLE_APEX, workspaceFromLocation, isWorkspaceSlug } from "../src/lib/workspace-host.ts";

test("with no env the apex is console.academorix.com", () => {
  assert.equal(CONSOLE_APEX, "console.academorix.com");
});

test("workspaceFromLocation extracts a valid slug from the host", () => {
  assert.equal(workspaceFromLocation("elite.console.academorix.com", ""), "elite");
});

test("workspaceFromLocation works with a port", () => {
  assert.equal(workspaceFromLocation("elite.console.academorix.com:5173", ""), "elite");
});

test("workspaceFromLocation returns null for apex host", () => {
  assert.equal(workspaceFromLocation("console.academorix.com", ""), null);
});

test("workspaceFromLocation returns null for reserved label", () => {
  assert.equal(workspaceFromLocation("www.console.academorix.com", ""), null);
});

test("workspaceFromLocation returns null for nested label", () => {
  assert.equal(workspaceFromLocation("a.b.console.academorix.com", ""), null);
});

test("workspaceFromLocation returns null for unrelated host", () => {
  assert.equal(workspaceFromLocation("evil.example.com", ""), null);
});

test("workspaceFromLocation extracts from ?workspace= query on apex", () => {
  assert.equal(workspaceFromLocation("console.academorix.com", "?workspace=Elite"), "elite");
});

test("workspaceFromLocation returns null for reserved label in query", () => {
  assert.equal(workspaceFromLocation("console.academorix.com", "?workspace=admin"), null);
});

test("workspaceFromLocation returns null for invalid slug in query", () => {
  assert.equal(workspaceFromLocation("console.academorix.com", "?workspace=not valid"), null);
});

import { isOwnHost, resolveHostWorkspace } from "../src/lib/workspace-host.ts";

test("isOwnHost returns true for console apex", () => {
  assert.equal(isOwnHost("console.academorix.com"), true);
  assert.equal(isOwnHost("console.academorix.com:443"), true);
});

test("isOwnHost returns true for subdomain of console apex", () => {
  assert.equal(isOwnHost("anything.console.academorix.com"), true);
});

test("isOwnHost returns true for localhost", () => {
  assert.equal(isOwnHost("localhost"), true);
  assert.equal(isOwnHost("localhost:5173"), true);
});

test("isOwnHost returns true for localhost subdomains", () => {
  assert.equal(isOwnHost("dev.localhost"), true);
});

test("isOwnHost returns true for 127.0.0.1", () => {
  assert.equal(isOwnHost("127.0.0.1"), true);
});

test("isOwnHost returns true for workers.dev", () => {
  assert.equal(isOwnHost("my-app.workers.dev"), true);
});

test("isOwnHost returns false for custom domain", () => {
  assert.equal(isOwnHost("portal.example.com"), false);
});

test("resolveHostWorkspace returns location slug without calling fetch", async () => {
  const fetchMock = () => {
    throw new Error("Should not be called");
  };
  const slug = await resolveHostWorkspace(
    "elite.console.academorix.com",
    "",
    /** @type any */ (fetchMock),
    "https://api.example.com",
  );
  assert.equal(slug, "elite");
});

test("resolveHostWorkspace returns null for own host without calling fetch", async () => {
  const fetchMock = () => {
    throw new Error("Should not be called");
  };
  const slug = await resolveHostWorkspace(
    "console.academorix.com",
    "",
    /** @type any */ (fetchMock),
    "https://api.example.com",
  );
  assert.equal(slug, null);
});

test("resolveHostWorkspace fetches and returns slug for custom domain", async () => {
  const fetchMock = async (/** @type string */ url) => {
    if (url.includes("/tenancy/workspace-by-host?host=portal.example.com")) {
      return new Response(JSON.stringify({ slug: "elite" }), { status: 200 });
    }
    return new Response(null, { status: 404 });
  };
  const slug = await resolveHostWorkspace(
    "portal.example.com",
    "",
    /** @type any */ (fetchMock),
    "https://api.example.com",
  );
  assert.equal(slug, "elite");
});

test("resolveHostWorkspace returns null for 404", async () => {
  const fetchMock = async () => new Response(null, { status: 404 });
  const slug = await resolveHostWorkspace(
    "unknown.example.com",
    "",
    /** @type any */ (fetchMock),
    "https://api.example.com",
  );
  assert.equal(slug, null);
});

test("resolveHostWorkspace returns null on network error", async () => {
  const fetchMock = async () => {
    throw new Error("Network error");
  };
  const slug = await resolveHostWorkspace(
    "portal.example.com",
    "",
    /** @type any */ (fetchMock),
    "https://api.example.com",
  );
  assert.equal(slug, null);
});

test("resolveHostWorkspace returns null for invalid slug in response", async () => {
  const fetchMock = async () => new Response(JSON.stringify({ slug: "Bad Slug" }), { status: 200 });
  const slug = await resolveHostWorkspace(
    "portal.example.com",
    "",
    /** @type any */ (fetchMock),
    "https://api.example.com",
  );
  assert.equal(slug, null);
});
