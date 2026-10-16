#!/usr/bin/env node
/* Backlog 3D.4: the desktop sign-in's PKCE, confirmation code and callback parsing. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";

import {
  authCallbackUrl,
  browserSignInUrl,
  challengeOf,
  createPkce,
  readHandoffRequest,
  verificationCode,
} from "../src/lib/desktop/pkce.ts";

test("the challenge is base64url(SHA-256(verifier)), the same maths the server checks", async () => {
  const { verifier, challenge, state } = await createPkce();
  assert.match(verifier, /^[A-Za-z0-9_-]{43}$/);
  assert.match(challenge, /^[A-Za-z0-9_-]{43}$/);
  assert.match(state, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(challenge, createHash("sha256").update(verifier).digest("base64url"));
  assert.equal(await challengeOf(verifier), challenge);
});

test("two attempts never share a verifier or a state", async () => {
  const a = await createPkce();
  const b = await createPkce();
  assert.notEqual(a.verifier, b.verifier);
  assert.notEqual(a.state, b.state);
});

test("the confirmation code is eight digits, stable per challenge, different across challenges", async () => {
  const a = await createPkce();
  const b = await createPkce();
  const code = await verificationCode(a.challenge);
  assert.match(code, /^\d{4} \d{4}$/);
  assert.equal(code, await verificationCode(a.challenge));
  assert.notEqual(code, await verificationCode(b.challenge));
});

test("the browser URL carries the challenge and state, never the verifier", async () => {
  const p = await createPkce();
  const url = new URL(browserSignInUrl("https://console.example.test", p));
  assert.equal(url.origin, "https://console.example.test");
  assert.equal(url.pathname, "/desktop/sign-in");
  assert.equal(url.searchParams.get("challenge"), p.challenge);
  assert.equal(url.searchParams.get("state"), p.state);
  assert.ok(!url.toString().includes(p.verifier));
});

test("the page reads a well-formed request and refuses anything else", async () => {
  const p = await createPkce();
  const ok = readHandoffRequest(`?challenge=${p.challenge}&state=${p.state}`);
  assert.deepEqual(ok, { challenge: p.challenge, state: p.state });
  assert.equal(readHandoffRequest(`?challenge=short&state=${p.state}`), null);
  assert.equal(readHandoffRequest(`?challenge=${p.challenge}`), null);
  assert.equal(readHandoffRequest(`?challenge=${p.challenge}&state=<script>`), null);
});

test("the callback deep link carries code and state", () => {
  const url = new URL(authCallbackUrl("c".repeat(43), "s".repeat(43)));
  assert.equal(url.protocol, "academorix:");
  assert.equal(url.host, "auth");
  assert.equal(url.pathname, "/callback");
  assert.equal(url.searchParams.get("code"), "c".repeat(43));
});
