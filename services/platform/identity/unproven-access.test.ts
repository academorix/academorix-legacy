import { randomBytes } from "node:crypto";

import { describe, expect, it } from "vitest";
import { identity } from "~encore/clients";

import { testSlug } from "../../lib/testing";
import { getAuth } from "./better-auth";
import { db } from "./db";

/*
 * Pre-account takeover (ACA-2170). Sign-up is open in every environment, so an attacker can
 * register a victim's address with a password of their own. It cannot sign in (the address is
 * unverified) — but when the real owner later proves the address by ANOTHER route, that password
 * must not come alive. Each route below is attacked, and each attack must fail; a legitimate
 * password sign-up must still work after its own verification link.
 *
 * Real Better Auth, real Postgres (the `purge_unproven_access` trigger, migration 33). No secret
 * is needed; the passwords are throwaway values made here.
 */

const CALLBACK = "http://localhost:3200/sign-up?verified=1";
const email = (label: string) => `${testSlug(label)}@example.test`;
const throwaway = (topic: string) =>
  `sentinel-${topic}-${randomBytes(6).toString("hex")}-never-printed`;

const register = (address: string, password: string | null) =>
  identity.registerAccount({
    email: address,
    password,
    firstName: "Mallory",
    lastName: "Attacker",
    locale: "en",
    callbackURL: CALLBACK,
  });

const userOf = (address: string) =>
  db.queryRow<{ id: string; emailVerified: boolean }>`
    SELECT id, "emailVerified" FROM "user" WHERE email = ${address}`;

const credentialCount = async (address: string): Promise<number> =>
  (
    await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM account a JOIN "user" u ON u.id = a."userId"
       WHERE u.email = ${address} AND a."providerId" = 'credential'`
  )?.n ?? 0;

const sessionCount = async (address: string): Promise<number> =>
  (
    await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM "session" s JOIN "user" u ON u.id = s."userId"
       WHERE u.email = ${address}`
  )?.n ?? 0;

/** A session left over from before the address was proven (what a purge must also remove). */
async function plantSession(address: string): Promise<string> {
  const u = await userOf(address);
  const token = randomBytes(24).toString("hex");
  await db.exec`
    INSERT INTO "session" (id, "userId", token, "expiresAt", "createdAt", "updatedAt")
    VALUES (${randomBytes(16).toString("hex")}, ${u!.id}, ${token},
            now() + interval '1 day', now(), now())`;
  return token;
}

const hasSession = async (token: string): Promise<boolean> =>
  !!(await db.queryRow`SELECT 1 AS x FROM "session" WHERE token = ${token}`);

const signsIn = async (address: string, password: string): Promise<boolean> =>
  getAuth()
    .api.signInEmail({ body: { email: address, password } })
    .then(() => true)
    .catch(() => false);

/** The attacker's move: the victim's address, the attacker's password. Unverified. */
async function attackerRegisters(address: string, password: string): Promise<void> {
  await register(address, password);
  expect((await userOf(address))?.emailVerified).toBe(false);
  expect(await credentialCount(address)).toBe(1);
}

/** The last link emailed to the address (the dev outbox), opened the way its kind says. */
async function openLastLink(address: string): Promise<void> {
  const { entry } = await identity.signupOutbox({ email: address });
  const token = new URL(entry!.url).searchParams.get("token")!;
  if (entry!.kind === "magic_link")
    await getAuth().api.magicLinkVerify({ query: { token }, headers: new Headers() });
  else await getAuth().api.verifyEmail({ query: { token } });
}

describe("no credential is usable before the address is verified", () => {
  it("the attacker's password does not sign in while the address is unverified", async () => {
    const address = email("pre");
    const attacker = throwaway("attacker");
    await attackerRegisters(address, attacker);
    expect(await signsIn(address, attacker)).toBe(false);
    expect(await sessionCount(address)).toBe(0);
  });
});

describe("the attack fails on every verification route", () => {
  it("magic link: the owner signs in by link, the attacker's password is gone", async () => {
    const address = email("magic");
    const attacker = throwaway("attacker");
    await attackerRegisters(address, attacker);
    const stale = await plantSession(address);

    // The real owner asks for a sign-in link (the sign-in screen) and opens it.
    await getAuth().api.signInMagicLink({
      body: { email: address, callbackURL: CALLBACK },
      headers: new Headers(),
    });
    await openLastLink(address);

    expect((await userOf(address))?.emailVerified).toBe(true);
    expect(await credentialCount(address)).toBe(0);
    // Only the owner's own new session remains; the one from before the proof is gone.
    expect(await hasSession(stale)).toBe(false);
    expect(await sessionCount(address)).toBe(1);
    expect(await signsIn(address, attacker)).toBe(false);
  });

  it("invite acceptance (staff / guardian invite, verified: false): purged at once, and still after the owner verifies", async () => {
    const address = email("invite");
    const attacker = throwaway("attacker");
    await attackerRegisters(address, attacker);
    const stale = await plantSession(address);

    // The academy invites the address: identity.createUser finds the unverified account.
    await identity.createUser({
      email: address,
      name: "Layla Haddad",
      password: null,
      givenName: "Layla",
      familyName: "Haddad",
      verified: false,
    });
    expect(await credentialCount(address)).toBe(0);
    expect(await hasSession(stale)).toBe(false);

    // The owner confirms the address with the verification link the invite sent.
    await openLastLink(address);
    expect((await userOf(address))?.emailVerified).toBe(true);
    expect(await signsIn(address, attacker)).toBe(false);
  });

  it("operator / SCIM / SSO invite (verified by us, no link): the verification purges the credential", async () => {
    const address = email("operator");
    const attacker = throwaway("attacker");
    await attackerRegisters(address, attacker);
    const stale = await plantSession(address);

    await identity.createUser({
      email: address,
      name: "Layla Haddad",
      password: null,
      givenName: "Layla",
      familyName: "Haddad",
    });

    expect((await userOf(address))?.emailVerified).toBe(true);
    expect(await credentialCount(address)).toBe(0);
    expect(await hasSession(stale)).toBe(false);
    expect(await signsIn(address, attacker)).toBe(false);
  });

  it("any other write that verifies the address (a provider link, our own SQL) is purged by the database", async () => {
    // Better Auth's provider link ends in `updateUser(id, { emailVerified: true })`, the same
    // write as this one: the guard sits on the column, not on a route.
    const address = email("provider");
    const attacker = throwaway("attacker");
    await attackerRegisters(address, attacker);
    const stale = await plantSession(address);

    await db.exec`UPDATE "user" SET "emailVerified" = true WHERE email = ${address}`;

    expect(await credentialCount(address)).toBe(0);
    expect(await hasSession(stale)).toBe(false);
    expect(await signsIn(address, attacker)).toBe(false);
  });

  it("a provider never links to an unverified local account (Better Auth's default, pinned)", async () => {
    const ctx = await getAuth().$context;
    const linking = (ctx.options.account as { accountLinking?: Record<string, unknown> })
      ?.accountLinking;
    expect(linking?.requireLocalEmailVerified).toBe(true);
    expect(linking?.enabled).not.toBe(false);
  });

  it("phone: a number can't be attached at sign-up, so no phone sign-in reaches an unverified account", async () => {
    // The attacker also tries to register the victim's address with their OWN phone number, to
    // sign in by SMS code later. Better Auth does not take the number from the sign-up body: the
    // account has none, and a number is attached only by a signed-in user (`updatePhoneNumber`).
    // Phone proof never writes the email's verification either (it sets phoneNumberVerified).
    const address = email("phone");
    await getAuth().api.signUpEmail({
      body: {
        email: address,
        name: "Mallory Attacker",
        password: throwaway("attacker"),
        phoneNumber: "+971500000001",
      } as never,
    });
    const row = await db.queryRow<{
      phoneNumber: string | null;
      phoneNumberVerified: boolean | null;
    }>`
      SELECT "phoneNumber", "phoneNumberVerified" FROM "user" WHERE email = ${address}`;
    expect(row?.phoneNumber ?? null).toBeNull();
    expect(row?.phoneNumberVerified ?? false).toBe(false);
    expect((await userOf(address))?.emailVerified).toBe(false);
  });
});

describe("a legitimate sign-up still works", () => {
  it("password sign-up: its own verification link keeps the password", async () => {
    const address = email("legit");
    const password = throwaway("owner");
    await register(address, password);
    expect(await signsIn(address, password)).toBe(false);

    await openLastLink(address);

    expect((await userOf(address))?.emailVerified).toBe(true);
    expect(await credentialCount(address)).toBe(1);
    expect(await signsIn(address, password)).toBe(true);
  });

  it("a verified account that signs in by magic link keeps its password", async () => {
    const address = email("verified");
    const password = throwaway("owner");
    await register(address, password);
    await openLastLink(address);

    await getAuth().api.signInMagicLink({
      body: { email: address, callbackURL: CALLBACK },
      headers: new Headers(),
    });
    await openLastLink(address);

    expect(await credentialCount(address)).toBe(1);
    expect(await signsIn(address, password)).toBe(true);
  });

  it("an account an internal caller makes with a password (the dev seed, an invite) keeps it", async () => {
    const address = email("seeded");
    const password = throwaway("owner");
    await identity.createUser({
      email: address,
      name: "Layla Haddad",
      password,
      givenName: "Layla",
      familyName: "Haddad",
    });
    expect((await userOf(address))?.emailVerified).toBe(true);
    expect(await signsIn(address, password)).toBe(true);
  });

  it("signing up twice with the same password keeps it (a double submit)", async () => {
    const address = email("double");
    const password = throwaway("owner");
    await register(address, password);
    await register(address, password);
    expect(await credentialCount(address)).toBe(1);
    await openLastLink(address);
    expect(await signsIn(address, password)).toBe(true);
  });
});

describe("signing up again for an unverified address", () => {
  it("with a different password drops the earlier one: whoever verifies inherits no password", async () => {
    // The victim tries to sign up after the attacker did: the attacker's password must not be
    // the one that comes alive when the victim clicks the link.
    const address = email("victim-second");
    const attacker = throwaway("attacker");
    const victim = throwaway("victim");
    await attackerRegisters(address, attacker);

    await register(address, victim);
    expect(await credentialCount(address)).toBe(0);

    await openLastLink(address);
    expect((await userOf(address))?.emailVerified).toBe(true);
    expect(await signsIn(address, attacker)).toBe(false);
    expect(await signsIn(address, victim)).toBe(false);
  });

  it("asking for a sign-in link instead drops the earlier password too", async () => {
    const address = email("victim-link");
    const attacker = throwaway("attacker");
    await attackerRegisters(address, attacker);

    await register(address, null);
    expect(await credentialCount(address)).toBe(0);

    await openLastLink(address);
    expect(await signsIn(address, attacker)).toBe(false);
  });
});
