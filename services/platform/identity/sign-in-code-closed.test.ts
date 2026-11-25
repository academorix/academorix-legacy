/* oxlint-disable vitest/no-disabled-tests -- typed sign-in code not mounted on launch; see ACA-2246 */
import { describe, expect, it, vi } from "vitest";
import { identity } from "~encore/clients";

import type * as EnvConfigModule from "../../lib/env-config";
import { testSlug } from "../../lib/testing";
import { getAuth } from "./better-auth";
import { db } from "./db";

/*
 * Invite-only (staging and production): the sign-in code keeps every protection of the magic
 * link. An unknown address gets no mail, no code and no account, and the caller still gets the
 * neutral "sent" answer; a code can never create an account. Sign-up is open in `encore test`
 * (envConfig().signupOpen), so this file runs it closed, as the other invite-only tests do.
 */

vi.mock("../../lib/env-config", async (importOriginal) => {
  const real = await importOriginal<typeof EnvConfigModule>();
  return { ...real, envConfig: () => ({ ...real.envConfig(), signupOpen: false }) };
});

const CALLBACK = "http://localhost:3200/sign-in";
const email = (label: string) => `${testSlug(label)}@example.test`;

const askForLink = (address: string) =>
  getAuth().api.signInMagicLink({
    body: { email: address, callbackURL: CALLBACK },
    headers: new Headers(),
    returnHeaders: true,
  });

/** The asking browser's cookie (F46) as a request's `cookie` header. */
const browserCookie = (headers: Headers): string =>
  headers
    .getSetCookie()
    .filter((c) => c.includes("sign_in_code_browser"))
    .map((c) => c.split(";")[0])
    .join("; ");

// The account and the code. (Better Auth stores the link's row before it hands the link to our
// sender, which drops it for an unknown address: a row nobody holds the token of, never mailed.)
async function rowsFor(address: string) {
  const user = await db.queryRow`SELECT 1 AS hit FROM "user" WHERE email = ${address}`;
  const verification = await db.rawQueryAll<{ identifier: string }>(
    `SELECT identifier FROM verification WHERE identifier = $1`,
    `sign-in-otp-${address}`,
  );
  return { user, verification };
}

// typed sign-in code not mounted on launch (CTO: launch identity wins, 25 Nov); see ACA-2246
describe.skip("sign-in code while sign-up is closed", () => {
  it("an unknown address: neutral answer, no mail, no code, no account", async () => {
    const address = email("unknown");
    const known = email("known-answer");
    await identity.createUser({
      email: known,
      name: "Layla Haddad",
      password: null,
      givenName: "Layla",
      familyName: "Haddad",
    });

    const unknownAnswer = await askForLink(address);
    const knownAnswer = await askForLink(known);
    // The same body for both: nothing says whether the address has an account.
    expect(unknownAnswer.response).toEqual(knownAnswer.response);
    expect(unknownAnswer.response).toEqual({ status: true });
    // And the same cookies (F46: both get the browser cookie, with a different random value).
    expect(browserCookie(unknownAnswer.headers)).toMatch(/sign_in_code_browser=/);
    expect(browserCookie(knownAnswer.headers)).toMatch(/sign_in_code_browser=/);
    const names = (h: Headers) => h.getSetCookie().map((c) => c.split("=")[0]);
    expect(names(unknownAnswer.headers)).toEqual(names(knownAnswer.headers));

    expect((await identity.signupOutbox({ email: address })).entry).toBeNull();
    expect(await rowsFor(address)).toEqual({ user: null, verification: [] });
    // The known address got the link and the code in one mail.
    const mail = (await identity.signupOutbox({ email: known })).entry;
    expect(mail?.kind).toBe("magic_link");
    expect(mail?.code).toMatch(/^\d{6}$/);
  });

  it("a code for an unknown address answers invalid and creates nothing", async () => {
    const address = email("no-account");
    await expect(
      // @ts-expect-error -- signInEmailOTP is not mounted on launch (CTO, 25 Nov); see ACA-2246
      getAuth().api.signInEmailOTP({
        body: { email: address, otp: "123456", name: "New Person" },
        headers: new Headers(),
      }),
    ).rejects.toMatchObject({ body: { code: "INVALID_OTP" } });
    expect(await rowsFor(address)).toEqual({ user: null, verification: [] });
  });

  it("a member can still sign in with the code", async () => {
    const address = email("member");
    await identity.createUser({
      email: address,
      name: "Layla Haddad",
      password: null,
      givenName: "Layla",
      familyName: "Haddad",
    });
    await db.exec`UPDATE "user" SET "emailVerified" = true WHERE email = ${address}`;
    const asked = await askForLink(address);
    const mail = (await identity.signupOutbox({ email: address })).entry;
    // @ts-expect-error -- signInEmailOTP is not mounted on launch (CTO, 25 Nov); see ACA-2246
    const signedIn = await getAuth().api.signInEmailOTP({
      body: { email: address, otp: mail!.code! },
      headers: new Headers({ cookie: browserCookie(asked.headers) }),
    });
    expect(signedIn.token).toBeTruthy();
  });
});
