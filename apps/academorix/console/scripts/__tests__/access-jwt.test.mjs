#!/usr/bin/env node
/* The staging console Worker verifies the Cloudflare Access token itself (CTO, 27 Nov;
 * src/worker/access-jwt.ts): RS256 only, a known kid, a valid signature, the team's issuer, the
 * configured AUD, an unexpired exp and sane nbf / iat. Everything else, unset config and an
 * unreachable key endpoint included, is refused. Keys are made in the test (access-jwt-fixture.mjs). */
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import {
  accessTeamOrigin,
  CLOCK_SKEW_SECONDS,
  resetAccessKeys,
  UNSET_PLACEHOLDER,
  verifyAccessJwt,
} from "../../src/worker/access-jwt.ts";
import {
  ACCESS,
  AUD,
  b64url,
  CERTS_URL,
  claims,
  ISSUER,
  jwks,
  otherPair,
  sign,
} from "../access-jwt-fixture.mjs";

const NOW = Date.UTC(2026, 10, 27, 12, 0, 0);
const SEC = Math.floor(NOW / 1000);

/** The team's key endpoint: counts fetches; `mode` "ok" | "500" | "throw" | "garbage". */
function certs(mode = "ok") {
  const seen = [];
  const f = async (url) => {
    seen.push(String(url));
    assert.equal(String(url), CERTS_URL, "keys only ever come from the configured team");
    if (mode === "throw") throw new TypeError("network down");
    if (mode === "500") return new Response("no", { status: 500 });
    if (mode === "garbage") return new Response("not json");
    return Response.json(jwks());
  };
  return { f, seen };
}

const verify = (token, f = certs().f, config = ACCESS, now = NOW) =>
  verifyAccessJwt(token, config, f, now);

beforeEach(() => resetAccessKeys());

test("a valid token passes and reports who it is", async () => {
  const token = await sign(claims(SEC));
  assert.deepEqual(await verify(token), {
    ok: true,
    email: "dev@figentra.com",
    commonName: null,
  });
  // A service token carries its client id instead of an email; a single-string aud is fine.
  const service = await sign(
    claims(SEC, { email: undefined, common_name: "abc.access", aud: AUD }),
  );
  assert.deepEqual(await verify(service), { ok: true, email: null, commonName: "abc.access" });
});

test("the team domain may be configured as a label, a host or an https origin", async () => {
  for (const teamDomain of [
    "academorix-test",
    "academorix-test.cloudflareaccess.com",
    "https://Academorix-Test.cloudflareaccess.com/",
  ]) {
    assert.equal(accessTeamOrigin(teamDomain), ISSUER, teamDomain);
    resetAccessKeys();
    const r = await verify(await sign(claims(SEC)), certs().f, { teamDomain, aud: AUD });
    assert.equal(r.ok, true, teamDomain);
  }
  for (const bad of [
    undefined,
    "",
    " ",
    "evil.com",
    "a/b",
    "-x",
    "academorix.cloudflareaccess.com.evil.com",
    "http://academorix.cloudflareaccess.com",
  ])
    assert.equal(accessTeamOrigin(bad), null, String(bad));
});

test("config missing or malformed: refused, and no key is even fetched", async () => {
  const token = await sign(claims(SEC));
  const { f, seen } = certs();
  for (const config of [
    {},
    { teamDomain: ACCESS.teamDomain },
    { aud: AUD },
    { teamDomain: ACCESS.teamDomain, aud: "  " },
    { teamDomain: "", aud: AUD },
    { teamDomain: "evil.example.com/x", aud: AUD },
    // The deploy's placeholder for a key nobody filled in Infisical (deploy-frontends.sh): unset.
    { teamDomain: ACCESS.teamDomain, aud: UNSET_PLACEHOLDER },
    { teamDomain: ACCESS.teamDomain, aud: ` ${UNSET_PLACEHOLDER} ` },
    { teamDomain: UNSET_PLACEHOLDER, aud: AUD },
  ]) {
    const r = await verify(token, f, config);
    assert.equal(r.ok, false, JSON.stringify(config));
    assert.equal(r.reason, "not configured");
  }
  assert.equal(seen.length, 0);
  // The same placeholder the deploy script writes (PLACEHOLDER in deploy-frontends.sh).
  assert.equal(UNSET_PLACEHOLDER, "__unset__");
});

test("missing or malformed tokens are refused", async () => {
  const valid = await sign(claims(SEC));
  const [h, b] = valid.split(".");
  for (const [label, token] of [
    ["missing", undefined],
    ["null", null],
    ["empty", ""],
    ["spaces", "   "],
    ["two parts", `${h}.${b}`],
    ["four parts", `${valid}.x`],
    ["not base64url", `${h}.${b}.a+b/c=`],
    ["header not JSON", `${b64url("nope")}.${b}.abc`],
    ["header an array", `${b64url([1])}.${b}.abc`],
    ["payload null", `${h}.${b64url("null")}.abc`],
    ["far too long", `${h}.${"a".repeat(9000)}.abc`],
  ]) {
    const r = await verify(token);
    assert.equal(r.ok, false, label);
  }
});

test("only RS256 with a key id: alg none, HS256 and a missing kid are refused", async () => {
  const body = b64url(claims(SEC));
  const unsigned = `${b64url({ alg: "none", kid: "k1" })}.${body}.`;
  assert.equal((await verify(unsigned)).ok, false);
  const noneSig = `${b64url({ alg: "none", kid: "k1" })}.${body}.AAAA`;
  assert.equal((await verify(noneSig)).reason, "unsupported algorithm");
  // HS256 "signed" with the public key's modulus as a shared secret (the classic confusion).
  const hsHead = b64url({ alg: "HS256", kid: "k1" });
  const hmacKey = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(jwks().keys[0].n),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const hsSig = await crypto.subtle.sign(
    "HMAC",
    hmacKey,
    new TextEncoder().encode(`${hsHead}.${body}`),
  );
  const hs = `${hsHead}.${body}.${Buffer.from(hsSig).toString("base64url")}`;
  assert.equal((await verify(hs)).reason, "unsupported algorithm");
  assert.equal((await verify(await sign(claims(SEC), { alg: "RS512" }))).ok, false);
  assert.equal((await verify(await sign(claims(SEC), { kid: "" }))).reason, "no key id");
});

test("an unknown kid refetches the keys once, then is refused", async () => {
  const { f, seen } = certs();
  assert.equal((await verify(await sign(claims(SEC)), f)).ok, true);
  assert.equal(seen.length, 1);
  // Cached: a second valid token needs no fetch.
  assert.equal((await verify(await sign(claims(SEC)), f)).ok, true);
  assert.equal(seen.length, 1);
  // An unknown kid after the refetch window: one refetch, still unknown, refused.
  const later = NOW + 2 * 60_000;
  const unknown = await sign(claims(Math.floor(later / 1000)), { kid: "k9" });
  assert.equal((await verify(unknown, f, ACCESS, later)).reason, "unknown key");
  assert.equal(seen.length, 2);
  // Within a minute of that, another unknown kid does not refetch again.
  assert.equal((await verify(unknown, f, ACCESS, later + 10_000)).reason, "unknown key");
  assert.equal(seen.length, 2);
});

test("the keys are refetched once their short TTL has passed", async () => {
  const { f, seen } = certs();
  assert.equal((await verify(await sign(claims(SEC)), f)).ok, true);
  const later = NOW + 6 * 60_000;
  assert.equal(
    (await verify(await sign(claims(Math.floor(later / 1000))), f, ACCESS, later)).ok,
    true,
  );
  assert.equal(seen.length, 2);
});

test("a tampered payload or a token signed by another key is refused", async () => {
  const valid = await sign(claims(SEC));
  const [h, , s] = valid.split(".");
  const tampered = `${h}.${b64url(claims(SEC, { email: "owner@figentra.com" }))}.${s}`;
  assert.equal((await verify(tampered)).reason, "bad signature");
  const c = valid.charAt(valid.length - 2);
  const flipped = `${valid.slice(0, -2)}${c === "A" ? "B" : "A"}${valid.slice(-1)}`;
  assert.equal((await verify(flipped)).ok, false);
  const foreign = await sign(claims(SEC), { key: otherPair.privateKey });
  assert.equal((await verify(foreign)).reason, "bad signature");
});

test("wrong issuer or wrong audience is refused", async () => {
  for (const iss of [
    "https://other.cloudflareaccess.com",
    `${ISSUER}/`,
    "academorix-test.cloudflareaccess.com",
    undefined,
  ])
    assert.equal((await verify(await sign(claims(SEC, { iss })))).reason, "wrong issuer", iss);
  for (const aud of [
    "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210",
    ["another-app"],
    [],
    undefined,
    [AUD.toUpperCase()],
    { aud: AUD },
  ])
    assert.equal(
      (await verify(await sign(claims(SEC, { aud })))).reason,
      "wrong audience",
      JSON.stringify(aud),
    );
  // The token names several apps, one of them ours: fine.
  assert.equal((await verify(await sign(claims(SEC, { aud: ["x", AUD] })))).ok, true);
});

test("expired, not yet valid, issued in the future or no expiry: refused (small skew allowed)", async () => {
  const at = async (over) => verify(await sign(claims(SEC, over)));
  assert.equal((await at({ exp: SEC - CLOCK_SKEW_SECONDS - 1 })).reason, "expired");
  assert.equal((await at({ exp: SEC - 3600 })).reason, "expired");
  assert.equal((await at({ exp: SEC - 5 })).ok, true, "within the skew");
  assert.equal((await at({ exp: undefined })).reason, "no expiry");
  assert.equal((await at({ exp: "9999999999" })).reason, "no expiry");
  assert.equal((await at({ nbf: SEC + 600 })).reason, "not yet valid");
  assert.equal((await at({ nbf: "0" })).reason, "not yet valid");
  assert.equal((await at({ nbf: SEC + 5 })).ok, true, "within the skew");
  assert.equal((await at({ iat: SEC + 600 })).reason, "issued in the future");
  assert.equal((await at({ iat: undefined, nbf: undefined })).ok, true);
  // The same token, later: expired.
  const token = await sign(claims(SEC));
  assert.equal((await verify(token, certs().f, ACCESS, NOW + 3600_000)).reason, "expired");
});

test("a token naming no person and no service token is refused", async () => {
  const r = await verify(await sign(claims(SEC, { email: undefined, common_name: "" })));
  assert.equal(r.reason, "no identity");
});

test("the key endpoint failing refuses (never lets a token through)", async () => {
  const token = await sign(claims(SEC));
  for (const mode of ["throw", "500", "garbage"]) {
    resetAccessKeys();
    const { f, seen } = certs(mode);
    const r = await verify(token, f);
    assert.equal(r.ok, false, mode);
    assert.equal(r.reason, "keys unavailable", mode);
    assert.equal(seen.length, 1, mode);
  }
  // A key set with no usable key (wrong kty / alg / use) is the same as an unknown kid.
  resetAccessKeys();
  const odd = async () =>
    Response.json({
      keys: [
        { ...jwks().keys[0], kty: "EC" },
        { ...jwks().keys[0], alg: "HS256" },
        { ...jwks().keys[0], use: "enc" },
      ],
    });
  assert.equal((await verify(token, odd)).reason, "unknown key");
});
