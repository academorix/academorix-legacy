import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";
import { identity, tenancy } from "~encore/clients";

import { rateLimitKey, type RateLimitRule } from "#lib/rate-limit";
import { idem, testSlug } from "#lib/testing";
import { resolveAuth } from "../../identity/services/auth.service";
import { getAuth } from "../../identity/services/better-auth.service";
import { signupAttempts } from "../../../infra/cache";
import { db } from "../../../infra/database";
import {
  limitSignup,
  limitSignupStatus,
  SIGNUP_CLAIM_TTL_MS,
  SIGNUP_LIMITS,
  SIGNUP_STATUS_LIMITS,
} from "../actions/signup.action";

/*
 * Self-serve sign-up end to end on the backend: register → the "emailed" link (the local dev
 * outbox; ResendApiKey is unset in tests) → Better Auth verifies → a real session → found the
 * academy → the SAME session is now in the new academy as its owner. Plus magic-link sign-up,
 * no enumeration for an existing address, and the rate limits. No secret is needed.
 */

const CALLBACK = "http://localhost:3200/sign-up?verified=1";
const email = (label: string) => `${testSlug(label)}@example.test`;
/** 32 random bytes, base64url. */
const CLAIM = /^[A-Za-z0-9_-]{43}$/;

const register = (address: string, password: string | null = "correct horse battery staple") =>
  identity.registerAccount({
    email: address,
    password,
    firstName: "Layla",
    lastName: "Haddad",
    locale: "ar",
    callbackURL: CALLBACK,
  });

async function verified(address: string): Promise<boolean> {
  const r = await db.queryRow<{ emailVerified: boolean }>`
    SELECT "emailVerified" FROM "user" WHERE email = ${address}`;
  return r?.emailVerified ?? false;
}

describe("POST /signup/account → verify → POST /signup/academy", () => {
  it("signs up with a password, verifies, founds an academy on a 15-day trial and enters it", async () => {
    const address = email("happy");
    expect(await register(address)).toEqual({
      status: "verification_sent",
      email: address,
      method: "password",
      claim: expect.stringMatching(CLAIM),
      // The nonce cookie only the signing-up browser holds (ACA-2430): httpOnly, never readable.
      setCookie: expect.stringMatching(/^academorix-signup-nonce-[a-z0-9-]+=[\w-]{43}; .*HttpOnly/),
    });
    expect(await verified(address)).toBe(false);

    // The link Better Auth "sent" (dev outbox — never logged).
    const { entry } = await identity.signupOutbox({ email: address });
    expect(entry?.kind).toBe("verify_email");
    const url = new URL(entry!.url);
    expect(url.searchParams.get("callbackURL")).toBe(CALLBACK);
    await getAuth().api.verifyEmail({
      query: { token: new URLSearchParams(url.hash.slice(1)).get("token")! },
    });
    expect(await verified(address)).toBe(true);

    // A real Better Auth session (as after the link's auto sign-in) → AuthData with no tenant.
    const { token } = await identity.devSignIn({ email: address });
    const before = await resolveAuth({ authorization: `Bearer ${token}` });
    expect(before.tenantID).toBeNull();
    expect(before.sessionRef).not.toBeNull();

    const slug = `happy-${testSlug("h")}`;
    const created = await tenancy.createAcademy(
      {
        idempotencyKey: idem(),
        name: "Happy Swim Club",
        sports: ["swimming"],
        country: "AE",
        language: "en",
        slug,
      },
      { authData: before },
    );
    // Every new academy starts a 15-day trial on Pro (owner decision 2026-10-03).
    expect(created.plan).toMatchObject({ plan: "pro", status: "trialing", daysLeft: 15 });
    // Entering the academy replaced the session's token (ACA-2769, flag identity.sessionRotation):
    // the answer hands the new one to this bearer caller and the old one is refused. With the flag
    // off nothing is handed over and the token from before stays the session's.
    const live = created.sessionToken ?? token;
    const oldToken = await resolveAuth({ authorization: `Bearer ${token}` }).then(
      () => "live",
      (e: { code?: string }) => e.code,
    );
    expect(oldToken).toBe(created.sessionToken ? "unauthenticated" : "live");
    // …and is not read-only on the session that created it.
    expect((await resolveAuth({ authorization: `Bearer ${live}` })).tenantReadOnly).toBe(false);

    // The same session is now in the new academy, as its owner.
    const after = await resolveAuth({ authorization: `Bearer ${live}` });
    expect(after.sessionRef).toBe(before.sessionRef);
    expect(after.tenantID).toBe(created.tenantId);
    expect(after.grants.map((g) => g.role)).toEqual(["owner"]);
    expect(after.personID).toMatch(/^per_/);
  });

  it("signs up with a magic link (the link creates the account, already verified)", async () => {
    const address = email("magic");
    expect(await register(address, null)).toMatchObject({ method: "magic_link" });
    const { entry } = await identity.signupOutbox({ email: address });
    expect(entry?.kind).toBe("magic_link");
    const token = new URLSearchParams(new URL(entry!.url).hash.slice(1)).get("token")!;
    await getAuth().api.magicLinkVerify({ query: { token }, headers: new Headers() });
    expect(await verified(address)).toBe(true);
  });

  it("signing up again before verifying sends a fresh verification link", async () => {
    // Better Auth answers a duplicate sign-up with a silent success; the visitor still needs a link.
    const address = email("again");
    await register(address);
    const first = (await identity.signupOutbox({ email: address })).entry;
    expect(first?.kind).toBe("verify_email");
    await new Promise((r) => setTimeout(r, 1100)); // the link's token is stamped to the second
    expect(await register(address)).toEqual({
      status: "verification_sent",
      email: address,
      method: "password",
      claim: expect.stringMatching(CLAIM),
      setCookie: expect.any(String), // always present (the nonce cookie, or an expired no-op)
    });
    const second = (await identity.signupOutbox({ email: address })).entry;
    expect(second?.kind).toBe("verify_email");
    expect(second?.url).not.toBe(first?.url);
    expect(await verified(address)).toBe(false);
  });

  it("answers the same for an address that already has an account (no enumeration)", async () => {
    const address = email("exists");
    await identity.createUser({
      email: address,
      name: "Existing Person",
      password: null,
      givenName: "Existing",
      familyName: "Person",
    });
    expect(await register(address)).toEqual({
      status: "verification_sent",
      email: address,
      method: "password",
      claim: expect.stringMatching(CLAIM),
      setCookie: expect.any(String), // always present (the nonce cookie, or an expired no-op)
    });
    // Nothing that verifies or signs in was sent: only an "account exists" notice.
    expect((await identity.signupOutbox({ email: address })).entry).toBeNull();
  });

  it("validates the request", async () => {
    await expect(register("not-an-email")).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(register(email("short"), "short")).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await expect(
      identity.registerAccount({
        email: email("cb"),
        password: null,
        firstName: "A",
        lastName: "B",
        locale: "en",
        callbackURL: "https://evil.example/steal",
      }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("rate-limits one address (5 an hour), across sign-up and resend", async () => {
    const address = email("limit");
    for (let i = 0; i < 3; i++) await register(address, null);
    for (let i = 0; i < 2; i++)
      await identity.resendVerification({ email: address, callbackURL: CALLBACK });
    await expect(register(address, null)).rejects.toMatchObject({ code: "resource_exhausted" });
  });

  it("rate-limits one network (20 an hour)", async () => {
    const ip = `203.0.113.${Math.floor(Math.random() * 250)}`;
    const now = Date.now();
    for (let i = 0; i < SIGNUP_LIMITS.ip.max; i++) await limitSignup(ip, email(`n${i}`), now);
    await expect(limitSignup(ip, email("n-last"), now)).rejects.toMatchObject({
      code: "resource_exhausted",
    });
  });

  it("the dev outbox exists only in local / test (it is a 404 elsewhere)", async () => {
    // Covered by devSignInAllowed's own test (the same guard); here: an unknown address is empty.
    expect((await identity.signupOutbox({ email: email("nobody") })).entry).toBeNull();
  });
});

describe("POST /signup/status (the signing-up tab learns the link was opened elsewhere)", () => {
  const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");
  const status = (claim: string) => identity.signupStatus({ claim });

  /** Open the last emailed link (as the phone would). */
  async function openLink(address: string) {
    const { entry } = await identity.signupOutbox({ email: address });
    const token = new URLSearchParams(new URL(entry!.url).hash.slice(1)).get("token")!;
    if (entry!.kind === "magic_link")
      await getAuth().api.magicLinkVerify({ query: { token }, headers: new Headers() });
    else await getAuth().api.verifyEmail({ query: { token } });
  }

  it("password sign-up: false until the link is opened, then true", async () => {
    const address = email("claim-pw");
    const { claim } = await register(address);
    expect(claim).toMatch(CLAIM);
    expect(await status(claim)).toEqual({ verified: false });
    await openLink(address);
    expect(await status(claim)).toEqual({ verified: true });
    // Asking again still answers (a reload of the tab); the first "true" is recorded.
    expect(await status(claim)).toEqual({ verified: true });
    const row = await db.queryRow<{ used_at: Date | null }>`
      SELECT used_at FROM signup_claims WHERE claim_hash = ${sha256(claim)}`;
    expect(row?.used_at).toBeInstanceOf(Date);
  });

  it("magic-link sign-up: true once the link has created the (verified) account", async () => {
    const address = email("claim-ml");
    const { claim } = await register(address, null);
    expect(await status(claim)).toEqual({ verified: false });
    await openLink(address);
    expect(await status(claim)).toEqual({ verified: true });
  });

  it("stores only the claim's hash, bound to the new account, expiring in 30 minutes", async () => {
    const address = email("claim-row");
    const { claim } = await register(address);
    // The raw claim is never stored.
    expect(
      await db.queryRow`SELECT 1 AS hit FROM signup_claims WHERE claim_hash = ${claim}`,
    ).toBeNull();
    const row = await db.queryRow<{
      user_id: string | null;
      ttl_ms: number;
    }>`SELECT user_id,
        (EXTRACT(EPOCH FROM expires_at - created_at) * 1000)::int AS ttl_ms
      FROM signup_claims WHERE claim_hash = ${sha256(claim)}`;
    const user = await db.queryRow<{ id: string }>`SELECT id FROM "user" WHERE email = ${address}`;
    expect(row?.user_id).toBe(user!.id);
    expect(Math.abs(row!.ttl_ms - SIGNUP_CLAIM_TTL_MS)).toBeLessThan(5_000);
  });

  it("an expired claim answers false even after verification", async () => {
    const address = email("claim-exp");
    const { claim } = await register(address);
    await openLink(address);
    await db.exec`
      UPDATE signup_claims SET expires_at = now() - interval '1 second'
      WHERE claim_hash = ${sha256(claim)}`;
    expect(await status(claim)).toEqual({ verified: false });
  });

  it("an unknown or malformed claim answers false, with the same shape", async () => {
    expect(await status("A".repeat(43))).toEqual({ verified: false });
    expect(await status("")).toEqual({ verified: false });
    expect(await status("not a claim!")).toEqual({ verified: false });
    expect(await status("x".repeat(5000))).toEqual({ verified: false });
  });

  it("never answers true for an address that already had a verified account (no enumeration)", async () => {
    const address = email("claim-exists");
    await identity.createUser({
      email: address,
      name: "Existing Person",
      password: null,
      givenName: "Existing",
      familyName: "Person",
    });
    await db.exec`UPDATE "user" SET "emailVerified" = true WHERE email = ${address}`;
    const { claim } = await register(address);
    expect(claim).toMatch(CLAIM);
    expect(await status(claim)).toEqual({ verified: false });
    const { claim: magic } = await register(address, null);
    expect(await status(magic)).toEqual({ verified: false });
  });

  it("an unverified address signing up again can follow its new link", async () => {
    const address = email("claim-again");
    await register(address);
    await new Promise((r) => setTimeout(r, 1100)); // the link's token is stamped to the second
    const { claim } = await register(address);
    expect(await status(claim)).toEqual({ verified: false });
    await openLink(address);
    expect(await status(claim)).toEqual({ verified: true });
  });

  /*
   * The status limits are large (600 per claim, 1 200 per IP an hour), so these tests bring a
   * counter to "max - 3" directly instead of making ~1 800 sequential cache round trips — on
   * Encore's build runner (in-process miniredis) that loop alone outran the 30 s test timeout,
   * and vitest does not cancel a timed-out test, so its loop kept hammering the cache under
   * the next test. The last few hits still go through the real limiter.
   */
  const fillTo = async (rule: RateLimitRule, value: string, now: number, count: number) => {
    await signupAttempts.set(rateLimitKey(rule, value, now), count);
  };

  it("rate-limits one claim and one network", async () => {
    const now = Date.now();
    const claim = `rl${testSlug("c")}`.replace(/[^A-Za-z0-9_-]/g, "").padEnd(43, "x");
    const { claim: perClaim, ip: perIp } = SIGNUP_STATUS_LIMITS;
    await fillTo(perClaim, claim, now, perClaim.max - 3);
    for (let i = 0; i < 3; i++) await limitSignupStatus(null, claim, now);
    await expect(limitSignupStatus(null, claim, now)).rejects.toMatchObject({
      code: "resource_exhausted",
    });

    const ip = `198.51.100.${Math.floor(Math.random() * 250)}`;
    await fillTo(perIp, ip, now, perIp.max - 3);
    for (let i = 0; i < 3; i++) await limitSignupStatus(ip, `${claim}${i}`, now);
    await expect(limitSignupStatus(ip, `${claim}-last`, now)).rejects.toMatchObject({
      code: "resource_exhausted",
    });
    // Counters are per value: another network with a fresh claim still answers.
    await expect(limitSignupStatus(`${ip}1`, `${claim}-other`, now)).resolves.toBeUndefined();
  });

  it("the endpoint itself is rate-limited per claim", async () => {
    const claim = "Z".repeat(30) + testSlug("e").replace(/[^A-Za-z0-9_-]/g, "");
    const rule = SIGNUP_STATUS_LIMITS.claim;
    // The endpoint counts at its own Date.now(): fill this window and the next, so a test that
    // straddles an hour boundary still hits a full counter.
    const now = Date.now();
    await fillTo(rule, claim, now, rule.max);
    await fillTo(rule, claim, now + rule.windowMs, rule.max);
    await expect(status(claim)).rejects.toMatchObject({ code: "resource_exhausted" });
  });
});
