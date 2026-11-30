#!/usr/bin/env node
/*
 * Sentinel for the support chat's sensitive-route gate (spec 046, 6.7-6.11). The console's support
 * chat is Chatwoot only (C11: Intercom removed); the route list it never loads on lives in
 * src/functions/chat-routes.function.ts. Node runs the TS module directly (type stripping), with `node:test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { isSensitiveRoute } from "../../src/functions/chat-routes.function.ts";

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

test("the console carries no Intercom loader any more (C11: one support-chat mount point)", () => {
  const hook = readFileSync(
    new URL("../../src/functions/support-chat.function.ts", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(hook, /intercom/i);
});
