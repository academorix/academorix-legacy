import { createHmac, randomBytes } from "node:crypto";

import { describe, expect, it } from "vitest";
import { toPublicId } from "@academorix/db";
import { identity } from "~encore/clients";

import { envConfig } from "#lib/env-config";
import { testSlug } from "#lib/testing";
import { getAuth } from "../services/better-auth.service";
import { db } from "../../../infra/database";
import { devOutboxEntry } from "../services/mailer.service";
import { clickVerificationLink } from "../../../__tests__/testing";
import {
  clearOwnVerificationForToken,
  consumeSignupNonce,
  hs256Payload,
  markOwnVerification,
  noncesFromCookie,
  signupNonceCookieName,
} from "../services/unproven-access.service";

/*
 * Pre-account takeover (ACA-2430). Sign-up is open in every environment, so an attacker can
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

/** The `name=value` pair of the nonce cookie a password sign-up set (what the browser stores). */
const cookieOf = (r: { setCookie: string }): string => {
  expect(r.setCookie.startsWith(`${signupNonceCookieName()}=`)).toBe(true);
  return r.setCookie.split(";")[0]!;
};

/** Did a sign-up set a nonce cookie? (Otherwise only the harmless expired one.) */
const setsNonce = (r: { setCookie: string }): boolean =>
  r.setCookie.startsWith(`${signupNonceCookieName()}=`);

/** The attacker's move: the victim's address, the attacker's password. Unverified. Returns the attacker's cookie. */
async function attackerRegisters(address: string, password: string): Promise<string> {
  const r = await register(address, password);
  expect((await userOf(address))?.emailVerified).toBe(false);
  expect(await credentialCount(address)).toBe(1);
  return cookieOf(r);
}

/** The last link emailed to the address (the dev outbox), opened the way its kind says. */
async function openLastLink(address: string): Promise<void> {
  const { entry } = await identity.signupOutbox({ email: address });
  const token = new URLSearchParams(new URL(entry!.url).hash.slice(1)).get("token")!;
  if (entry!.kind === "magic_link")
    await getAuth().api.magicLinkVerify({ query: { token }, headers: new Headers() });
  else await getAuth().api.verifyEmail({ query: { token } });
}

/**
 * A click on the last emailed verification link as a BROWSER makes it: over HTTP, with the cookie
 * it holds (or none). Better Auth then has a request to read the nonce cookie from; a direct
 * `auth.api` call has none (that is our own server code, never a click).
 */
const clickLastLink = clickVerificationLink;

const marksFor = async (address: string): Promise<number> =>
  (
    await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM email_verification_marks m JOIN "user" u ON u.id = m.user_id
       WHERE u.email = ${address}`
  )?.n ?? 0;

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
    await clickLastLink(address);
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
    const cookie = cookieOf(await register(address, password));
    expect(await signsIn(address, password)).toBe(false);

    await clickLastLink(address, cookie);

    expect((await userOf(address))?.emailVerified).toBe(true);
    expect(await credentialCount(address)).toBe(1);
    expect(await signsIn(address, password)).toBe(true);
  });

  it("a verified account that signs in by magic link keeps its password", async () => {
    const address = email("verified");
    const password = throwaway("owner");
    const cookie = cookieOf(await register(address, password));
    await clickLastLink(address, cookie);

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
    const first = cookieOf(await register(address, password));
    // The second submit (the same password: it made the credential) gets a fresh real nonce that
    // replaces the first, so the browser's latest cookie is the one that works.
    const second = cookieOf(await register(address, password));
    expect(second).not.toBe(first);
    expect(await credentialCount(address)).toBe(1);
    await clickLastLink(address, second);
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

    await clickLastLink(address);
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

describe("only a click from the browser that made the credential keeps the password", () => {
  it("the cookie is httpOnly + SameSite=Lax, holds a random nonce, and only its hash is stored", async () => {
    const address = email("cookie");
    const r = await register(address, throwaway("owner"));
    const attrs = r.setCookie.split(";").map((p) => p.trim());
    expect(attrs[0]).toMatch(new RegExp(`^${signupNonceCookieName()}=[A-Za-z0-9_-]{43}$`));
    expect(signupNonceCookieName()).toMatch(/^academorix-signup-nonce-[a-z0-9-]+$/);
    expect(attrs).toEqual(expect.arrayContaining(["HttpOnly", "SameSite=Lax", "Path=/"]));
    expect(attrs.some((a) => a.startsWith("Max-Age=86400"))).toBe(true);
    const nonce = attrs[0]!.split("=")[1]!;
    const row = await db.queryRow<{ nonce_hash: string }>`
      SELECT n.nonce_hash FROM signup_nonces n JOIN "user" u ON u.id = n.user_id
       WHERE u.email = ${address}`;
    expect(row?.nonce_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(row?.nonce_hash).not.toContain(nonce);
  });

  it("an attacker's sign-up, then the victim's click with no cookie: password and sessions purged, the victim stays signed in", async () => {
    const address = email("victim-click");
    const attacker = throwaway("attacker");
    await attackerRegisters(address, attacker);
    const stale = await plantSession(address);

    await clickLastLink(address); // the victim's browser holds no nonce

    expect((await userOf(address))?.emailVerified).toBe(true);
    expect(await credentialCount(address)).toBe(0);
    expect(await hasSession(stale)).toBe(false);
    expect(await signsIn(address, attacker)).toBe(false);
    // autoSignInAfterVerification: the victim has their own session, and sets a password later.
    expect(await sessionCount(address)).toBe(1);
    expect(await marksFor(address)).toBe(0);
  });

  it("the same browser's own link keeps the password, uses the nonce once, and leaves no mark", async () => {
    const address = email("own-browser");
    const password = throwaway("owner");
    const cookie = cookieOf(await register(address, password));

    await clickLastLink(address, cookie);

    expect(await signsIn(address, password)).toBe(true);
    expect(await credentialCount(address)).toBe(1);
    expect(await marksFor(address)).toBe(0);
    const left = await db.queryRow`
      SELECT 1 AS x FROM signup_nonces n JOIN "user" u ON u.id = n.user_id WHERE u.email = ${address}`;
    expect(left).toBeNull();
  });

  it("a click from another device (the phone, no cookie) purges, even for the person who signed up", async () => {
    const address = email("phone-click");
    const password = throwaway("owner");
    await register(address, password);

    await clickLastLink(address); // opened on the phone: the laptop's cookie isn't there

    expect((await userOf(address))?.emailVerified).toBe(true);
    expect(await credentialCount(address)).toBe(0);
    expect(await signsIn(address, password)).toBe(false);
    expect(await sessionCount(address)).toBe(1); // signed in by the link, sets a password later
  });

  it("a click carrying someone else's nonce (or a forged one) purges", async () => {
    const address = email("wrong-cookie");
    const other = email("wrong-cookie-other");
    const password = throwaway("owner");
    await register(address, password);
    const otherCookie = cookieOf(await register(other, throwaway("other")));

    await clickLastLink(address, otherCookie);
    expect(await credentialCount(address)).toBe(0);

    const forged = email("forged-cookie");
    await register(forged, password);
    await clickLastLink(forged, `${signupNonceCookieName()}=${"A".repeat(43)}`);
    expect(await credentialCount(forged)).toBe(0);
  });

  it("a repeated sign-up (same password) then the victim's click purges: its new link carries no mark", async () => {
    const address = email("repeat-click");
    const attacker = throwaway("attacker");
    await attackerRegisters(address, attacker);
    // Signing up again with the same password mails a new link (the attacker, who made the
    // credential, gets a fresh nonce; the victim has none).
    expect(setsNonce(await register(address, attacker))).toBe(true);
    expect(await credentialCount(address)).toBe(1);

    await clickLastLink(address); // the victim

    expect(await credentialCount(address)).toBe(0);
    expect(await signsIn(address, attacker)).toBe(false);
  });

  it("an operator's resend then the owner's click purges", async () => {
    const address = email("ops-resend");
    const password = throwaway("attacker");
    await attackerRegisters(address, password);
    const u = await userOf(address);

    expect(await identity.opsResendVerification({ userId: toPublicId("user", u!.id) })).toEqual({
      sent: true,
    });
    await clickLastLink(address);

    expect((await userOf(address))?.emailVerified).toBe(true);
    expect(await credentialCount(address)).toBe(0);
    expect(await signsIn(address, password)).toBe(false);
  });

  it("a refused click (a bad token) leaves no mark behind", async () => {
    const address = email("refused-click");
    const cookie = cookieOf(await register(address, throwaway("owner")));
    const entry = devOutboxEntry(address)!;
    const url = new URL(entry.url);
    url.searchParams.set("token", "not-a-real-token");
    await getAuth().handler(new Request(url, { headers: { cookie } }));
    expect(await marksFor(address)).toBe(0);
    expect((await userOf(address))?.emailVerified).toBe(false);
  });
});

describe("after the purge the person sets a password themselves", () => {
  it("Better Auth's reset-password creates a credential on an account that has none", async () => {
    const address = email("reset-after-purge");
    await attackerRegisters(address, throwaway("attacker"));
    await clickLastLink(address); // the victim; the credential is purged
    expect(await credentialCount(address)).toBe(0);

    expect(await identity.forgotPassword({ email: address })).toEqual({ status: "reset_sent" });
    const entry = devOutboxEntry(address);
    expect(entry?.kind).toBe("reset_password");
    const token = new URLSearchParams(new URL(entry!.url).hash.slice(1)).get("token")!;
    const chosen = throwaway("victim");
    expect(await identity.resetPassword({ token, newPassword: chosen })).toEqual({
      status: "password_reset",
    });

    expect(await credentialCount(address)).toBe(1);
    expect(await signsIn(address, chosen)).toBe(true);
  });
});

describe("an invitee who resets their password before their first sign-in link keeps it", () => {
  it("invite, reset, then the sign-in link: verified by the reset, the chosen password still signs in", async () => {
    const address = email("invite-reset");
    await identity.createUser({
      email: address,
      name: "Omar Saleh",
      password: null,
      givenName: "Omar",
      familyName: "Saleh",
      verified: false,
    });
    expect((await userOf(address))?.emailVerified).toBe(false);

    expect(await identity.forgotPassword({ email: address })).toEqual({ status: "reset_sent" });
    const token = new URLSearchParams(new URL(devOutboxEntry(address)!.url).hash.slice(1)).get(
      "token",
    )!;
    const chosen = throwaway("invitee");
    expect(await identity.resetPassword({ token, newPassword: chosen })).toEqual({
      status: "password_reset",
    });
    // The reset link was mailed to the address: completing it proves the mailbox.
    expect((await userOf(address))?.emailVerified).toBe(true);
    expect(await marksFor(address)).toBe(0);
    expect(await signsIn(address, chosen)).toBe(true);

    await getAuth().api.signInMagicLink({
      body: { email: address, callbackURL: CALLBACK },
      headers: new Headers(),
    });
    await openLastLink(address);
    expect(await credentialCount(address)).toBe(1);
    expect(await signsIn(address, chosen)).toBe(true);
  });
});

describe("an invite purges an unverified account even when it already has a person", () => {
  it("createUser's early return for an existing person does not skip the purge", async () => {
    const address = email("person-purge");
    const attacker = throwaway("attacker");
    await attackerRegisters(address, attacker);
    // The first invite creates the person (and purges).
    await identity.createUser({
      email: address,
      name: "Layla Haddad",
      password: null,
      givenName: "Layla",
      familyName: "Haddad",
      verified: false,
    });
    // The attacker's credential reappears (a path we did not foresee): the next invite finds an
    // unverified account WITH a person, which used to return before any purge.
    const ctx = await getAuth().$context;
    const u = await userOf(address);
    await ctx.internalAdapter.createAccount({
      userId: u!.id,
      providerId: "credential",
      accountId: u!.id,
      password: await ctx.password.hash(attacker),
    });
    expect(await credentialCount(address)).toBe(1);
    expect(
      (
        await db.queryRow<{ personId: string | null }>`
        SELECT "personId" FROM "user" WHERE email = ${address}`
      )?.personId,
    ).toBeTruthy();

    await identity.createUser({
      email: address,
      name: "Layla Haddad",
      password: null,
      givenName: "Layla",
      familyName: "Haddad",
      verified: false,
    });

    expect(await credentialCount(address)).toBe(0);
  });
});

describe("Better Auth's own sign-up route is closed to HTTP callers", () => {
  const base = () => envConfig().apiBaseUrl.replace(/\/$/, "");

  it("POST /auth/sign-up/email over HTTP is refused (it skips Turnstile, the ceiling and the nonce)", async () => {
    const address = email("bypass");
    const res = await getAuth().handler(
      new Request(`${base()}/auth/sign-up/email`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:3200" },
        body: JSON.stringify({
          email: address,
          name: "Mallory Attacker",
          password: throwaway("attacker"),
        }),
      }),
    );
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "IDENTITY_SIGN_UP_USE_SIGNUP_ACCOUNT" });
    expect(await userOf(address)).toBeNull();
  });

  it("the same without an Origin (a script) is refused too, and server-side calls still work", async () => {
    const address = email("bypass-script");
    const res = await getAuth().handler(
      new Request(`${base()}/auth/sign-up/email`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: address, name: "M A", password: throwaway("attacker") }),
      }),
    );
    expect(res.status).toBe(403);
    expect(await userOf(address)).toBeNull();
    // registerAccount / createUser call it with no request: that path is the one that works.
    const ok = email("server-side");
    await register(ok, throwaway("owner"));
    expect(await userOf(ok)).not.toBeNull();
  });
});

describe("a verification with no request writes no mark", () => {
  it("a direct server-side verifyEmail call purges the password (there is no browser to prove)", async () => {
    const address = email("no-request");
    const password = throwaway("owner");
    await register(address, password);
    const token = new URLSearchParams(new URL(devOutboxEntry(address)!.url).hash.slice(1)).get(
      "token",
    )!;
    await getAuth().api.verifyEmail({ query: { token } });
    expect((await userOf(address))?.emailVerified).toBe(true);
    expect(await credentialCount(address)).toBe(0);
    expect(await signsIn(address, password)).toBe(false);
  });
});

describe("the mark is cleared only for a signed token", () => {
  const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
  const sign = (payload: unknown, secret: string, alg = "HS256") => {
    const head = `${b64({ alg, typ: "JWT" })}.${b64(payload)}`;
    return `${head}.${createHmac("sha256", secret).update(head).digest("base64url")}`;
  };
  const SECRET = "sentinel-jwt-secret-5c1e7a-never-printed";

  it("hs256Payload: a valid signature yields the payload; a wrong secret, alg or shape yields null", () => {
    const t = sign({ email: "a@example.test" }, SECRET);
    expect(hs256Payload(t, SECRET)).toEqual({ email: "a@example.test" });
    expect(hs256Payload(t, "another secret")).toBeNull();
    expect(hs256Payload(sign({ email: "a@example.test" }, SECRET, "none"), SECRET)).toBeNull();
    expect(hs256Payload(`${t}.x`, SECRET)).toBeNull();
    expect(hs256Payload("garbage", SECRET)).toBeNull();
    expect(hs256Payload(t.replace(/\.[^.]+$/, ".AAAA"), SECRET)).toBeNull();
  });

  it("an unsigned or forged token leaves the mark; a signed one clears it", async () => {
    const address = email("clear-mark");
    await register(address, throwaway("owner"));
    const u = (await userOf(address))!;
    await markOwnVerification(u.id);
    expect(await marksFor(address)).toBe(1);

    await clearOwnVerificationForToken(sign({ email: address }, "not the secret"), SECRET);
    await clearOwnVerificationForToken("not.a.jwt", SECRET);
    await clearOwnVerificationForToken(undefined, SECRET);
    expect(await marksFor(address)).toBe(1);

    await clearOwnVerificationForToken(sign({ email: address }, SECRET), SECRET);
    expect(await marksFor(address)).toBe(0);
  });
});

describe("the nonce cookie name carries the environment", () => {
  it("every cookie of the name is tried, so a stale twin never decides", async () => {
    const address = email("twin-cookie");
    const password = throwaway("owner");
    const pair = cookieOf(await register(address, password));
    const name = signupNonceCookieName();
    const header = `${name}=${"S".repeat(43)}; other=1; ${pair}`;
    expect(noncesFromCookie(header)).toHaveLength(2);
    // A cookie of another environment's name is not read at all.
    expect(noncesFromCookie(`academorix-signup-nonce-elsewhere=${"P".repeat(43)}`)).toEqual([]);
    const u = (await userOf(address))!;
    expect(await consumeSignupNonce(u.id, header)).toBe(true);
    expect(await consumeSignupNonce(u.id, header)).toBe(false);
  });
});
