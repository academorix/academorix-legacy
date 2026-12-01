#!/usr/bin/env node
/* Tests for capability-urls.mjs (ACA-2952, CTO ruling 1 Dec 2026; apps/academorix/docs/src/internal/standards/security.md
 * "Capability URLs"): one test per capability URL the CTO keeps in the path, proving it unguessable
 * (>= 128 random bits), expiring, revocable, served with Referrer-Policy: no-referrer and noindex,
 * on the real tree under plain node. The pending list is pinned so it can only shrink, and the URL
 * check's allow-list may name only these routes for class `capability`. */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  CAPABILITY_ROUTE_IDS,
  CAPABILITY_URLS,
  PROPERTIES,
  checkEvidence,
  checkRoute,
} from "../../src/core/scripts/check/capability-urls.mjs";
import { readAllowList } from "../../src/core/scripts/check/check-url-credentials.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..", "..", "..", "..", "..");

/**
 * What is not provable in this repository today, route by property. It only shrinks: a new pending
 * property fails here, and one that is proven must leave this list.
 */
const PENDING = {
  "player-card-share": [],
  "certificate-qr": ["unguessable", "expiring", "revocable"],
  "site-preview": [],
  "marketing-confirm": [],
};

for (const route of CAPABILITY_URLS)
  test(`capability URL ${route.id} (${route.url}): unguessable, expiring, revocable, no-referrer, noindex`, async () => {
    assert.deepEqual(Object.keys(route.properties).sort(), [...PROPERTIES].sort());
    const pending = await checkRoute(root, route);
    assert.deepEqual(pending, PENDING[route.id], `${route.id}: the pending conditions`);
  });

test("the pinned pending list names every route and no other", () => {
  assert.deepEqual(Object.keys(PENDING).sort(), [...CAPABILITY_ROUTE_IDS].sort());
});

test("evidence fails when the token is under 128 bits, or the enforcing line is gone", async () => {
  const dir = mkdtempSync(join(tmpdir(), "capability-urls-"));
  try {
    mkdirSync(join(dir, "svc"), { recursive: true });
    writeFileSync(
      join(dir, "svc/a.ts"),
      "const token = randomBytes(32);\nconst token = randomBytes(8);\n",
    );
    await assert.rejects(
      checkEvidence(dir, { file: "svc/a.ts", random: /const token = randomBytes\((\d+)\)/g }),
      /8 random bytes, at least 16/,
    );
    writeFileSync(join(dir, "svc/b.ts"), "const token = randomBytes(16);\n");
    assert.equal(
      await checkEvidence(dir, { file: "svc/b.ts", random: /const token = randomBytes\((\d+)\)/g }),
      "ok",
    );
    await assert.rejects(
      checkEvidence(dir, { file: "svc/b.ts", random: /const handle = randomBytes\((\d+)\)/g }),
      /no longer minted here/,
    );
    await assert.rejects(
      checkEvidence(dir, { file: "svc/b.ts", has: /expiresAt <= now/, says: "refuses expired" }),
      /refuses expired/,
    );
    assert.equal(await checkEvidence(dir, { pending: "outside this repository" }), "pending");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a route with no evidence for a condition fails", async () => {
  const route = { ...CAPABILITY_URLS[0], properties: { ...CAPABILITY_URLS[0].properties } };
  delete route.properties.noindex;
  await assert.rejects(checkRoute(root, route), /no evidence for noindex/);
});

test("every capability entry of the URL allow-list names one of these routes, and each route has one", () => {
  const entries = readAllowList(
    join(here, "../../src/core/scripts/check/url-credentials-allowlist.json"),
  );
  const named = new Set(entries.filter((e) => e.class === "capability").map((e) => e.route));
  for (const id of named) assert.ok(CAPABILITY_ROUTE_IDS.includes(id), id);
  for (const id of CAPABILITY_ROUTE_IDS) assert.ok(named.has(id), `${id}: no allow-list entry`);
});
