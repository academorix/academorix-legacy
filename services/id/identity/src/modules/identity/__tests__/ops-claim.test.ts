import { createHmac, randomBytes } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { identity, support } from "~encore/clients";

import { testSlug } from "#lib/testing";
import { resolveAuth } from "../services/auth.service";
import { issueBackupCodes } from "../actions/backup-codes";
import { getAuth } from "../services/better-auth.service";
import { db } from "../../../infra/database";
import { forgetSupportCaches } from "../actions/impersonation.action";
import { forgetOperatorSession } from "../../operator/services/operator-session.service";
import {
  opsAccessGranted,
  opsClaimForTest,
  opsClaimRequiredIn,
  verifyOpsClaim,
} from "../services/ops-claim.service";

/*
 * ACA-2141: operator authority needs the Ops Worker's signed claim for the session's own user. Unit tests of the
 * verification (the Worker's format, built here with an independent HMAC), then the real authHandler: a roster member's
 * console session (no claim) is refused operator authority, a forged / expired / wrong-person / wrong-host claim is
 * refused, a valid one passes, and the same session keeps working as a member throughout.
 */

const SECRET = randomBytes(32).toString("base64url");
const OTHER = randomBytes(32).toString("base64url");
const NOW = Date.UTC(2026, 10, 24, 12, 0, 0);
const sec = NOW / 1000;

function claim(
  over: Partial<{ v: number; email: string; host: string; iat: number; exp: number }> = {},
  secret = SECRET,
) {
  const payload = Buffer.from(
    JSON.stringify({
      v: 1,
      email: "sam@example.test",
      host: "ops.academorix.com",
      iat: sec,
      exp: sec + 60,
      ...over,
    }),
  ).toString("base64url");
  const body = `v1.${payload}`;
  return `${body}.${createHmac("sha256", secret).update(body).digest("base64url")}`;
}
const verdict = (h: string | null, email: string | null = "sam@example.test", at = NOW) =>
  verifyOpsClaim(h, [SECRET], email, at);

describe("verifyOpsClaim", () => {
  it("accepts a valid claim for the session's own user (case-insensitive email)", () => {
    expect(verdict(claim())).toEqual({
      ok: true,
      email: "sam@example.test",
      host: "ops.academorix.com",
    });
    expect(verdict(claim({ email: "Sam@Example.Test" }))).toMatchObject({ ok: true });
    for (const host of ["staging.ops.academorix.com", "ops.academorix.online"])
      expect(verdict(claim({ host }))).toMatchObject({ ok: true });
  });

  it("refuses a missing, malformed or over-long header", () => {
    for (const h of [null, undefined, "", "v1.x", "v2.a.b", "a.b.c.d", `v1.${"x".repeat(2000)}.y`])
      expect(
        verifyOpsClaim(h as string | null, [SECRET], "sam@example.test", NOW).ok,
        String(h),
      ).toBe(false);
  });

  it("refuses a forgery: another secret, an altered payload, no secret configured", () => {
    expect(verdict(claim({}, OTHER))).toEqual({ ok: false, reason: "bad signature" });
    const good = claim();
    const [v, , sig] = good.split(".");
    const tampered = `${v}.${Buffer.from(JSON.stringify({ v: 1, email: "boss@example.test", host: "ops.academorix.com", iat: sec, exp: sec + 60 })).toString("base64url")}.${sig}`;
    expect(verdict(tampered, "boss@example.test")).toEqual({ ok: false, reason: "bad signature" });
    expect(verifyOpsClaim(good, [], "sam@example.test", NOW)).toEqual({
      ok: false,
      reason: "no secret",
    });
    expect(verifyOpsClaim(good, ["  "], "sam@example.test", NOW).ok).toBe(false);
  });

  it("refuses an expired or not-yet-valid claim, the wrong host, the wrong person, and the wrong version", () => {
    expect(verdict(claim({ exp: sec - 1 }))).toEqual({ ok: false, reason: "expired" });
    expect(verdict(claim({ iat: sec + 3600, exp: sec + 3660 }))).toEqual({
      ok: false,
      reason: "not yet valid",
    });
    expect(verdict(claim({ host: "evil.example.com" }))).toEqual({
      ok: false,
      reason: "wrong host",
    });
    expect(verdict(claim({ host: "api.academorix.com" }))).toEqual({
      ok: false,
      reason: "wrong host",
    });
    expect(verdict(claim(), "someone.else@example.test")).toEqual({
      ok: false,
      reason: "wrong person",
    });
    expect(verdict(claim(), null)).toEqual({ ok: false, reason: "wrong person" });
    expect(verdict(claim({ v: 2 }))).toEqual({ ok: false, reason: "malformed" });
  });

  it("accepts either of two secrets while one is rotated", () => {
    expect(verifyOpsClaim(claim({}, OTHER), [SECRET, OTHER], "sam@example.test", NOW).ok).toBe(
      true,
    );
    expect(verifyOpsClaim(claim({}, SECRET), [SECRET, OTHER], "sam@example.test", NOW).ok).toBe(
      true,
    );
  });

  it("opsAccessGranted: not required (local, tests) always passes; required needs a valid claim", () => {
    const off = { required: false, secrets: [] as string[] };
    expect(opsAccessGranted(null, null, NOW, off).ok).toBe(true);
    const on = { required: true, secrets: [SECRET] };
    expect(opsAccessGranted(null, "sam@example.test", NOW, on).ok).toBe(false);
    expect(opsAccessGranted(claim(), "sam@example.test", NOW, on).ok).toBe(true);
    // Required with the secret missing: nobody is an operator (fails closed).
    expect(
      opsAccessGranted(claim(), "sam@example.test", NOW, { required: true, secrets: [] }).ok,
    ).toBe(false);
  });
});

const password = randomBytes(18).toString("base64url");
async function signedIn(label: string, name: string) {
  const email = `${testSlug(label)}@example.test`;
  const user = await identity.createUser({
    email,
    name,
    password,
    givenName: name.split(" ")[0]!,
    familyName: name.split(" ")[1] ?? "Test",
  });
  const token = (await getAuth().api.signInEmail({ body: { email, password } })).token;
  return { email, userId: user.userId, uuid: fromPublicId("user", user.userId), token };
}

describe("operator authority through the real authHandler (claim required)", () => {
  let op: Awaited<ReturnType<typeof signedIn>>;
  const call = (opsClaim?: string) =>
    resolveAuth({ authorization: `Bearer ${op.token}`, ...(opsClaim ? { opsClaim } : {}) });

  beforeAll(async () => {
    op = await signedIn("opsclaim", "Sam Support");
    await support.ensurePreviewOperator({ userId: op.userId });
    await db.exec`UPDATE "user" SET "twoFactorEnabled" = true WHERE id = ${op.uuid}`;
    // ACA-2764: a finished enrolment (two factors plus backup codes), so the claim alone decides.
    await db.exec`INSERT INTO "passkey" (id, "publicKey", "userId", "credentialID", counter, "deviceType", "backedUp")
      VALUES (${`pk-claim-${op.uuid}`}, ${"test-public-key"}, ${op.uuid}, ${`cred-claim-${op.uuid}`}, 0, 'multiDevice', true)`;
    await issueBackupCodes(op.uuid);
    await db.exec`UPDATE session SET "secondFactor" = 'totp', "secondFactorAt" = now() WHERE token = ${op.token}`;
    forgetSupportCaches();
    await forgetOperatorSession();
  });
  afterAll(() => opsClaimForTest(null));

  const nowClaim = (over: Parameters<typeof claim>[0] = {}, secret = SECRET) => {
    const n = Math.floor(Date.now() / 1000);
    return claim({ email: op.email, iat: n, exp: n + 60, ...over }, secret);
  };

  it("not required (the local and test default): the roster member is an operator with no claim", async () => {
    opsClaimForTest(null);
    expect((await call()).operator).toBe(true);
  });

  it("required: a console session of a roster member (no claim) is refused operator authority but still works as a member", async () => {
    opsClaimForTest({ required: true, secrets: [SECRET] });
    const a = await call();
    expect(a.operator).toBe(false);
    expect(a.userID).toBe(op.userId);
    expect(a.operatorSession).toBeUndefined();
  });

  it("required: a forged, expired, wrong-person, wrong-host or wrong-secret claim is refused", async () => {
    opsClaimForTest({ required: true, secrets: [SECRET] });
    const n = Math.floor(Date.now() / 1000);
    for (const bad of [
      nowClaim({}, OTHER),
      nowClaim({ exp: n - 10 }),
      nowClaim({ email: "someone.else@example.test" }),
      nowClaim({ host: "console.academorix.com" }),
      "v1.Zm9yZ2Vk.Zm9yZ2Vk",
    ])
      expect((await call(bad)).operator, bad.slice(0, 12)).toBe(false);
  });

  it("required: a valid claim for this user passes, and nobody is an operator when the secret is missing", async () => {
    opsClaimForTest({ required: true, secrets: [SECRET] });
    const a = await call(nowClaim());
    expect(a.operator).toBe(true);
    expect(a.operatorSession).toMatchObject({ state: "active" });
    opsClaimForTest({ required: true, secrets: [] });
    expect((await call(nowClaim())).operator).toBe(false);
  });
});

describe("where the claim is required (read-4, ACA-2141)", () => {
  const env = (name: string, type: string, cloud: string) => ({ name, type, cloud });

  it("is required in staging, production and anything unknown, never exempt by type", () => {
    for (const e of [
      env("staging", "production", "aws"),
      env("staging", "development", "aws"),
      env("staging-aws", "production", "aws"),
      env("production", "production", "aws"),
      env("prod", "development", "aws"),
      env("production", "development", "gcp"),
      env("something-new", "production", "aws"),
      env("something-new", "unknown", "aws"),
    ])
      expect(opsClaimRequiredIn(e), JSON.stringify(e)).toBe(true);
  });

  it("is not required where no Ops Worker can stand in front: local, tests, the development environment, PR previews", () => {
    for (const e of [
      env("local", "development", "local"),
      env("test", "test", "local"),
      env("dev", "development", "aws"),
      env("pr123", "ephemeral", "aws"),
      env("pr456", "ephemeral", "gcp"),
    ])
      expect(opsClaimRequiredIn(e), JSON.stringify(e)).toBe(false);
  });
});
