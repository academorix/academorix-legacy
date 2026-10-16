#!/usr/bin/env node
/* Backlog 3D.4: what the desktop app accepts when the system browser hands its sign-in back. */
import assert from "node:assert/strict";
import { test } from "node:test";

import { readAuthCallback } from "../src/lib/desktop/auth-callback.ts";
import { authCallbackUrl } from "../src/lib/desktop/pkce.ts";

const CODE = "c".repeat(43);
const STATE = "s".repeat(43);

test("the callback route carries a well-formed code and state", () => {
  assert.deepEqual(readAuthCallback(`?code=${CODE}&state=${STATE}`), { code: CODE, state: STATE });
  // The shell maps academorix://auth/callback?… to /auth/callback?… (src-tauri links.rs): the same query.
  const link = new URL(authCallbackUrl(CODE, STATE));
  assert.deepEqual(readAuthCallback(link.search), { code: CODE, state: STATE });
});

test("anything malformed is refused, never redeemed", () => {
  assert.equal(readAuthCallback(""), null);
  assert.equal(readAuthCallback(`?state=${STATE}`), null);
  assert.equal(readAuthCallback(`?code=${CODE}`), null);
  assert.equal(readAuthCallback(`?code=short&state=${STATE}`), null);
  assert.equal(readAuthCallback(`?code=${CODE}&state=<script>`), null);
  assert.equal(readAuthCallback(`?code=${CODE}${CODE}&state=${STATE}`), null);
});
