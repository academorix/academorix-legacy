#!/usr/bin/env node
/* Row 20.37, ADR 0014 §1: the console Worker's production host map. */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  afterSignInOrigin,
  hostRedirect,
  slugMoveRedirect,
  slugMoveUrl,
  workspaceLabel,
} from "../worker/hosts.ts";

const at = (u) => hostRedirect(new URL(u));

test("console. moves permanently to app., keeping path and query", () => {
  assert.deepEqual(at("https://console.academorix.com/teams?x=1"), {
    status: 301,
    location: "https://app.academorix.com/teams?x=1",
  });
  assert.equal(at("https://console.academorix.com/assets/a.js").status, 301);
});

test("auth. serves sign-in screens only", () => {
  assert.equal(at("https://auth.academorix.com/sign-in"), null);
  assert.equal(at("https://auth.academorix.com/reset-password?token=t"), null);
  assert.equal(at("https://auth.academorix.com/assets/index.js"), null);
  assert.deepEqual(at("https://auth.academorix.com/teams"), {
    status: 302,
    location: "https://app.academorix.com/teams",
  });
});

test("sign-in on app. or an academy host goes to auth., carrying the workspace", () => {
  assert.deepEqual(at("https://app.academorix.com/sign-in?next=%2Fteams"), {
    status: 302,
    location: "https://auth.academorix.com/sign-in?next=%2Fteams",
  });
  assert.deepEqual(at("https://kouta.academorix.com/sign-in/"), {
    status: 302,
    location: "https://auth.academorix.com/sign-in/?workspace=kouta",
  });
  assert.equal(at("https://kouta.academorix.com/teams"), null);
});

test("staging, nested, local and custom-domain hosts are untouched", () => {
  for (const u of [
    "https://staging.console.academorix.com/sign-in",
    "https://a.b.academorix.com/sign-in",
    "http://localhost:3200/sign-in",
    "https://portal.elitefc.ae/sign-in",
    "https://academorix-console.example.workers.dev/sign-in",
  ])
    assert.equal(at(u), null, u);
});

test("after sign-in on auth., back to the academy host or app.", () => {
  assert.equal(afterSignInOrigin("kouta"), "https://kouta.academorix.com");
  assert.equal(afterSignInOrigin(null), "https://app.academorix.com");
});

test("only page requests on a workspace host ask whether the slug moved", () => {
  const label = (u) => workspaceLabel(new URL(u));
  assert.equal(label("https://kouta.academorix.com/teams"), "kouta");
  assert.equal(label("https://kouta.academorix.com/assets/a.js"), null);
  for (const u of [
    "https://app.academorix.com/teams",
    "https://auth.academorix.com/sign-in",
    "https://console.academorix.com/",
    "https://a.b.academorix.com/",
    "https://portal.elitefc.ae/",
    "http://localhost:3200/",
  ])
    assert.equal(label(u), null, u);
  assert.equal(slugMoveUrl("kouta"), "https://api.academorix.com/public/tenancy/slug-moves/kouta");
});

test("an old workspace host moves permanently to the new slug, keeping path and query", () => {
  const old = new URL("https://kouta.academorix.com/teams?x=1");
  assert.deepEqual(slugMoveRedirect(old, "kouta-fc"), {
    status: 301,
    location: "https://kouta-fc.academorix.com/teams?x=1",
  });
  // Not moved, or a malformed answer: no redirect.
  assert.equal(slugMoveRedirect(old, "kouta"), null);
  assert.equal(slugMoveRedirect(old, "evil.example.com/"), null);
});
