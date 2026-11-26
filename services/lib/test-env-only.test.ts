import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK } from "jose";
import { beforeAll, describe, expect, it } from "vitest";

import { cfAccessIssuer, verifyCfAccessJwt } from "./cf-access";
import { CF_ACCESS_AUDIENCES, CF_ACCESS_TEAM_DOMAIN, cfAccessConfig } from "./env-config";
import { testEnvAllowed, testEnvKind, testEnvOnly, type TestEnvDeps } from "./test-env-only";

/*
 * The test-environment guard (lib/test-env-only.ts): Encore's environment first, then — outside a
 * local run — a Cloudflare Access token checked for signature, issuer, audience and expiry. Keys
 * here are made in the test (no network, nothing real); the config is passed in, so the shipped
 * `cfAccess.*` values (empty until Idris / the owner fill them) are checked separately.
 */

const TEAM = "figentra-test";
const ISSUER = `https://${TEAM}.cloudflareaccess.com`;
const AUD = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const CONFIG = { teamDomain: TEAM, audiences: [AUD] };

const LOCAL = { name: "local", type: "development", cloud: "local" };
const STAGING = { name: "staging-gcp", type: "development", cloud: "gcp" };
const PREVIEW = { name: "pr1234", type: "ephemeral", cloud: "gcp" };
const DEV = { name: "dev", type: "development", cloud: "encore" };

let deps: TestEnvDeps;
let sign: (
  claims: Record<string, unknown>,
  o?: { exp?: string | number; kid?: string; aud?: string; iss?: string },
) => Promise<string>;
let foreignToken: string;

beforeAll(async () => {
  const { privateKey, publicKey } = await generateKeyPair("RS256");
  const other = await generateKeyPair("RS256");
  const jwk: JWK = { ...(await exportJWK(publicKey)), kid: "k1", alg: "RS256", use: "sig" };
  deps = { config: CONFIG, keys: createLocalJWKSet({ keys: [jwk] }) };
  sign = (claims, o = {}) =>
    new SignJWT(claims)
      .setProtectedHeader({ alg: "RS256", kid: o.kid ?? "k1" })
      .setIssuer(o.iss ?? ISSUER)
      .setAudience(o.aud ?? AUD)
      .setIssuedAt()
      .setExpirationTime(o.exp ?? "5m")
      .sign(privateKey);
  foreignToken = await new SignJWT({ email: "dev@figentra.com" })
    .setProtectedHeader({ alg: "RS256", kid: "k1" })
    .setIssuer(ISSUER)
    .setAudience(AUD)
    .setExpirationTime("5m")
    .sign(other.privateKey);
});

describe("testEnvKind: where the test-environment endpoints may answer at all", () => {
  it("admits local runs, the dev environment, previews and the staging allow-list", () => {
    expect(testEnvKind(LOCAL)).toBe("local");
    expect(testEnvKind({ name: "local", type: "test", cloud: "local" })).toBe("local");
    expect(testEnvKind(DEV)).toBe("dev");
    expect(testEnvKind(PREVIEW)).toBe("preview");
    expect(testEnvKind(STAGING)).toBe("staging");
    expect(testEnvKind({ name: "staging-aws", type: "production", cloud: "aws" })).toBe("staging");
  });

  it("refuses production by name or type, staging look-alikes and anything unknown", () => {
    for (const env of [
      { name: "production", type: "production", cloud: "aws" },
      { name: "prod", type: "production", cloud: "encore" },
      { name: "prod-aws", type: "development", cloud: "aws" }, // a prod name whatever its type
      { name: "production-gcp", type: "ephemeral", cloud: "gcp" },
      { name: "something", type: "production", cloud: "gcp" },
      { name: "staging", type: "development", cloud: "encore" }, // old staging: not on the list
      { name: "staging-eu", type: "development", cloud: "gcp" },
      { name: "staging-gcp-2", type: "development", cloud: "gcp" },
      { name: "local", type: "production", cloud: "local" },
      { name: "local", type: "ephemeral", cloud: "local" },
      { name: "x", type: "test", cloud: "aws" },
    ]) {
      expect(testEnvKind(env), JSON.stringify(env)).toBeNull();
      expect(testEnvAllowed(env)).toBe(false);
    }
  });
});

describe("testEnvOnly: the Access token outside a local run", () => {
  it("a local run needs no token", async () => {
    expect(await testEnvOnly(LOCAL, null, deps)).toEqual({ kind: "local", accessIdentity: null });
  });

  it("production refuses, even with a valid Access token", async () => {
    const token = await sign({ email: "dev@figentra.com" });
    for (const env of [
      { name: "production", type: "production", cloud: "aws" },
      { name: "prod-aws", type: "production", cloud: "aws" },
    ])
      expect(await testEnvOnly(env, token, deps)).toBeNull();
  });

  it("staging, previews and dev admit a valid token and report its identity", async () => {
    const token = await sign({ email: "Dev@Figentra.com", sub: "u-1" });
    for (const [env, kind] of [
      [STAGING, "staging"],
      [PREVIEW, "preview"],
      [DEV, "dev"],
    ] as const)
      expect(await testEnvOnly(env, token, deps)).toEqual({
        kind,
        accessIdentity: "Dev@Figentra.com",
      });
    // A service token carries its client id instead of an email.
    const service = await sign({ common_name: "abc.access", sub: "" });
    expect((await testEnvOnly(STAGING, service, deps))?.accessIdentity).toBe("abc.access");
  });

  it("a missing or invalid token refuses", async () => {
    const valid = await sign({ email: "dev@figentra.com" });
    const forged = (claims: object) =>
      `${valid.split(".")[0]}.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.${valid.split(".")[2]}`;
    const unsigned = (claims: object) =>
      `${Buffer.from(JSON.stringify({ alg: "none" })).toString("base64url")}.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.`;
    const claims = { email: "x@y.z", aud: AUD, iss: ISSUER, exp: 9999999999 };
    const cases: [string, string | null | undefined][] = [
      ["missing", undefined],
      ["null", null],
      ["empty", ""],
      ["garbage", "not.a.jwt"],
      [
        "expired",
        await sign({ email: "dev@figentra.com" }, { exp: Math.floor(Date.now() / 1000) - 60 }),
      ],
      ["signed by another key", foreignToken],
      ["another Access app (aud)", await sign({ email: "dev@figentra.com" }, { aud: "other-app" })],
      [
        "another team (iss)",
        await sign({ email: "dev@figentra.com" }, { iss: "https://other.cloudflareaccess.com" }),
      ],
      ["no identity", await sign({ sub: "u-1" })],
      ["tampered payload", forged(claims)],
      ["alg none", unsigned(claims)],
      ["far too long", "a".repeat(9000)],
    ];
    for (const [label, token] of cases)
      expect(await testEnvOnly(STAGING, token, deps), label).toBeNull();
    // Another issuer: the same key, but a different team.
    const otherTeam = await testEnvOnly(STAGING, valid, {
      ...deps,
      config: { teamDomain: "someone-else", audiences: [AUD] },
    });
    expect(otherTeam).toBeNull();
  });

  it("fails closed while the Access settings are unset", async () => {
    const token = await sign({ email: "dev@figentra.com" });
    for (const config of [
      { teamDomain: "", audiences: [AUD] },
      { teamDomain: TEAM, audiences: [] },
      { teamDomain: TEAM, audiences: ["  "] },
      { teamDomain: "evil.example/x", audiences: [AUD] },
    ])
      expect(await testEnvOnly(STAGING, token, { ...deps, config })).toBeNull();
  });

  it("checks the clock: a token is refused once it has expired", async () => {
    const token = await sign({ email: "dev@figentra.com" }, { exp: "1m" });
    expect(await verifyCfAccessJwt(token, CONFIG, deps)).not.toBeNull();
    const later = new Date(Date.now() + 10 * 60_000);
    expect(await verifyCfAccessJwt(token, CONFIG, { ...deps, now: later })).toBeNull();
  });
});

describe("cfAccessIssuer / shipped config", () => {
  it("builds the issuer from a team label only", () => {
    expect(cfAccessIssuer("figentra")).toBe("https://figentra.cloudflareaccess.com");
    expect(cfAccessIssuer("https://Figentra.cloudflareaccess.com/")).toBe(
      "https://figentra.cloudflareaccess.com",
    );
    for (const bad of ["", " ", "evil.com", "a/b", "figentra.cloudflareaccess.com.evil.com", "-x"])
      expect(cfAccessIssuer(bad), bad).toBeNull();
  });

  it("the shipped values are config, not secrets: a team label and AUD tags, or unset", () => {
    expect(CF_ACCESS_TEAM_DOMAIN === "" || cfAccessIssuer(CF_ACCESS_TEAM_DOMAIN) !== null).toBe(
      true,
    );
    for (const key of ["dev", "preview", "staging"] as const) {
      for (const aud of CF_ACCESS_AUDIENCES[key]) expect(aud).toMatch(/^[a-f0-9]{64}$/);
      expect(cfAccessConfig(key).audiences.every((a) => a.trim() !== "")).toBe(true);
    }
  });
});
