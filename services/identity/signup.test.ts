import { describe, expect, it } from "vitest";
import { identity, tenancy } from "~encore/clients";

import { idem, testSlug } from "../lib/testing";
import { resolveAuth } from "./auth";
import { getAuth } from "./better-auth";
import { db } from "./db";
import { limitSignup, SIGNUP_LIMITS } from "./signup";

/*
 * Self-serve sign-up end to end on the backend: register → the "emailed" link (the local dev
 * outbox; ResendApiKey is unset in tests) → Better Auth verifies → a real session → found the
 * academy → the SAME session is now in the new academy as its owner. Plus magic-link sign-up,
 * no enumeration for an existing address, and the rate limits. No secret is needed.
 */

const CALLBACK = "http://localhost:3200/sign-up?verified=1";
const email = (label: string) => `${testSlug(label)}@example.test`;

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
    });
    expect(await verified(address)).toBe(false);

    // The link Better Auth "sent" (dev outbox — never logged).
    const { entry } = await identity.signupOutbox({ email: address });
    expect(entry?.kind).toBe("verify_email");
    const url = new URL(entry!.url);
    expect(url.searchParams.get("callbackURL")).toBe(CALLBACK);
    await getAuth().api.verifyEmail({ query: { token: url.searchParams.get("token")! } });
    expect(await verified(address)).toBe(true);

    // A real Better Auth session (as after the link's auto sign-in) → AuthData with no tenant.
    const { token } = await identity.devSignIn({ email: address });
    const before = await resolveAuth({ authorization: `Bearer ${token}` });
    expect(before.tenantID).toBeNull();
    expect(before.sessionID).not.toBeNull();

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
    // …and is not read-only on the session that created it.
    expect((await resolveAuth({ authorization: `Bearer ${token}` })).tenantReadOnly).toBe(false);

    // The same session is now in the new academy, as its owner.
    const after = await resolveAuth({ authorization: `Bearer ${token}` });
    expect(after.tenantID).toBe(created.tenantId);
    expect(after.grants.map((g) => g.role)).toEqual(["owner"]);
    expect(after.personID).toMatch(/^per_/);
  });

  it("signs up with a magic link (the link creates the account, already verified)", async () => {
    const address = email("magic");
    expect(await register(address, null)).toMatchObject({ method: "magic_link" });
    const { entry } = await identity.signupOutbox({ email: address });
    expect(entry?.kind).toBe("magic_link");
    const token = new URL(entry!.url).searchParams.get("token")!;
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
