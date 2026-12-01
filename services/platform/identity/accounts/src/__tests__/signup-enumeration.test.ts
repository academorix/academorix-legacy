import { describe, expect, it } from "vitest";
import { accounts as identity } from "~encore/clients";

import { testSlug } from "#lib/testing";
import { signupPostRefusal } from "../modules/signup/actions/signup.action";
import { cookiePair } from "./testing";
import {
  TURNSTILE_DEFAULTS,
  takeNewAccountSlot,
  turnstileForTest,
} from "../modules/identity/services/turnstile.service";
import { signupNonceCookieName } from "../modules/identity/services/unproven-access.service";

/*
 * Sign-up answers the same for every address (ACA-2430): the body shape, the status and the
 * `Set-Cookie` (one name, one set of attributes, a 43-character value), whether the address is
 * new, already verified, unverified with another password, or unverified with the same one; and a
 * ceiling refusal never depends on the address. Also: the login-CSRF guard on the endpoint.
 */

const email = (label: string) => `${testSlug(label)}@example.test`;
const CALLBACK = "http://localhost:3200/sign-up?verified=1";
const PASSWORD = "correct horse battery staple";
const OTHER = "another long passphrase here";

const register = (address: string, password: string | null = PASSWORD) =>
  identity.registerAccount({
    email: address,
    password,
    firstName: "Layla",
    lastName: "Haddad",
    locale: "en",
    callbackURL: CALLBACK,
  });

/** What a stranger can see of a response, with the random values blanked. */
const shape = (r: Awaited<ReturnType<typeof register>>) => ({
  keys: Object.keys(r).sort(),
  status: r.status,
  method: r.method,
  claimShape: /^[A-Za-z0-9_-]{43}$/.test(r.claim),
  cookie: r.setCookie.replace(/=[A-Za-z0-9_-]{43};/, "=<nonce>;"),
});

describe("the answer does not depend on whether the address has an account", () => {
  it("a new address, a verified one, and an unverified one (other password, same password) look the same", async () => {
    const fresh = await register(email("enum-new"));

    const verifiedAddress = email("enum-verified");
    await identity.createUser({
      email: verifiedAddress,
      name: "Layla Haddad",
      password: null,
      givenName: "Layla",
      familyName: "Haddad",
    });
    const verified = await register(verifiedAddress);

    const pendingAddress = email("enum-pending");
    await register(pendingAddress, PASSWORD);
    const different = await register(pendingAddress, OTHER);
    const pendingAgain = email("enum-pending-same");
    await register(pendingAgain, PASSWORD);
    const same = await register(pendingAgain, PASSWORD);

    const want = shape(fresh);
    expect(want.cookie).toMatch(
      new RegExp(
        `^${signupNonceCookieName()}=<nonce>; Path=/; Max-Age=86400; HttpOnly; SameSite=Lax`,
      ),
    );
    expect(want.claimShape).toBe(true);
    for (const other of [verified, different, same]) expect(shape(other)).toEqual(want);
    // The values themselves are all different, so none can be matched against another.
    const values = [fresh, verified, different, same].map((r) => cookiePair(r.setCookie));
    expect(new Set(values).size).toBe(4);
  });

  it("a sign-in link request carries the same harmless cookie whatever the address", async () => {
    const known = email("enum-link-known");
    await identity.createUser({
      email: known,
      name: "Layla Haddad",
      password: null,
      givenName: "Layla",
      familyName: "Haddad",
    });
    const a = await register(known, null);
    const b = await register(email("enum-link-new"), null);
    expect(shape(a)).toEqual(shape(b));
  });

  it("the ceiling refuses a new and an existing address alike (a 429 never depends on the address)", async () => {
    const existing = email("enum-ceiling-existing");
    await register(existing);
    const policy = { ...TURNSTILE_DEFAULTS, newAccountsPerHour: 10 };
    for (let i = 0; i < 10; i++) await takeNewAccountSlot(policy).catch(() => undefined);
    turnstileForTest({ policy });
    try {
      await expect(register(email("enum-ceiling-new"))).rejects.toMatchObject({
        code: "resource_exhausted",
      });
      await expect(register(existing)).rejects.toMatchObject({ code: "resource_exhausted" });
    } finally {
      turnstileForTest(null);
    }
  });
});

describe("login-CSRF on POST /signup/account", () => {
  const ours = (o: string) =>
    o === "https://console.academorix.com" || o === "http://localhost:3200";

  it("the console's call (JSON, an Origin of ours) is accepted", () => {
    expect(
      signupPostRefusal(
        {
          contentType: "application/json",
          origin: "https://console.academorix.com",
          hasHeaders: true,
        },
        ours,
      ),
    ).toBeNull();
    expect(
      signupPostRefusal(
        {
          contentType: "application/json; charset=utf-8",
          origin: "http://localhost:3200",
          hasHeaders: true,
        },
        ours,
      ),
    ).toBeNull();
  });

  it("a cross-site form post is refused: a form can only send these content types", () => {
    for (const contentType of [
      "application/x-www-form-urlencoded",
      "multipart/form-data; boundary=x",
      "text/plain",
      "text/plain;charset=UTF-8",
      "",
      undefined,
    ])
      expect(
        signupPostRefusal({ contentType, origin: "https://evil.example", hasHeaders: true }, ours),
      ).toBe("content_type");
  });

  it("JSON from a page that is not ours is refused (an Origin that is not one of ours, or 'null')", () => {
    for (const origin of [
      "https://evil.example",
      "null",
      "https://console.academorix.com.evil.example",
    ])
      expect(
        signupPostRefusal({ contentType: "application/json", origin, hasHeaders: true }, ours),
      ).toBe("origin");
  });

  it("no Origin is not a browser's POST (a script, the server): allowed on the content type alone", () => {
    expect(
      signupPostRefusal({ contentType: "application/json", origin: null, hasHeaders: true }, ours),
    ).toBeNull();
  });

  it("a server-side call (no request headers at all) is not judged", () => {
    expect(signupPostRefusal({ hasHeaders: false }, ours)).toBeNull();
  });
});
