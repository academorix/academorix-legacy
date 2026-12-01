import { createHash } from "node:crypto";

import { afterEach, describe, expect, it } from "vitest";
import { identity } from "~encore/clients";

import { testSlug } from "#lib/testing";
import {
  checkBreached,
  runBreachRechecks,
  setBreachRangeFetcher,
  type BreachRangeFetcher,
} from "../actions/breach-check.action";
import { getAuth } from "../services/better-auth.service";
import { db } from "../../../infra/database";
import { devOutboxEntry } from "../services/mailer.service";
import { clickVerificationLink, cookiePair } from "../../../__tests__/testing";
import { BREACHED_MESSAGE } from "../actions/password-policy.action";

/*
 * Spec 044 Requirement 5 on the backend: the Platform Minimum (8–128, common list, breach
 * check) on sign-up, reset and Better Auth's own routes; the k-anonymity lookup sends only the
 * 5-character prefix; a slow lookup fails open and queues a re-check that emails the account.
 * The range API is never reached: every test installs its own fetcher.
 */

const CALLBACK = "http://localhost:3200/sign-up?verified=1";
const email = (label: string) => `${testSlug(label)}@example.test`;
const sha1 = (s: string) => createHash("sha1").update(s).digest("hex").toUpperCase();

/** A fetcher that "knows" these passwords as breached and records every prefix asked. */
function corpus(...breached: string[]) {
  const asked: string[] = [];
  const f: BreachRangeFetcher = async (prefix) => {
    asked.push(prefix);
    const lines = breached
      .map(sha1)
      .filter((h) => h.startsWith(prefix))
      .map((h) => `${h.slice(5)}:42`);
    // Padding lines (count 0) are not hits.
    lines.push(`${"0".repeat(35)}:0`);
    return lines.join("\r\n");
  };
  return { f, asked };
}

const slow: BreachRangeFetcher = (_p, signal) =>
  new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Error("aborted"))));

let restore: BreachRangeFetcher | null = null;
function use(f: BreachRangeFetcher) {
  const prev = setBreachRangeFetcher(f);
  restore ??= prev;
}
afterEach(() => {
  if (restore) setBreachRangeFetcher(restore);
  restore = null;
});

const register = (address: string, password: string | null) =>
  identity.registerAccount({
    email: address,
    password,
    firstName: "Omar",
    lastName: "Saleh",
    locale: "en",
    callbackURL: CALLBACK,
  });

describe("Property 4: the breach check leaks only the prefix and fails open", () => {
  it("sends only the first five hex characters and matches the suffix locally", async () => {
    const c = corpus("hunter2hunter2");
    use(c.f);
    expect(await checkBreached("hunter2hunter2")).toBe("breached");
    expect(await checkBreached("a perfectly fine passphrase")).toBe("clean");
    expect(c.asked.every((p) => /^[0-9A-F]{5}$/.test(p))).toBe(true);
    expect(c.asked).toContain(sha1("hunter2hunter2").slice(0, 5));
  });

  it("past the deadline it answers skipped and queues one re-check (suffix stored as an HMAC)", async () => {
    use(slow);
    const address = email("slow");
    const pwd = "slow lookup passphrase";
    expect(await checkBreached(pwd, { recheckFor: address, deadlineMs: 30 })).toBe("skipped");
    expect(await checkBreached(pwd, { recheckFor: address, deadlineMs: 30 })).toBe("skipped");
    const rows = await db.queryAll<{ prefix: string; suffix_hash: string }>`
      SELECT prefix, suffix_hash FROM breach_rechecks WHERE email = ${address}`;
    expect(rows).toHaveLength(1);
    expect(rows[0]!.prefix).toBe(sha1(pwd).slice(0, 5));
    expect(rows[0]!.suffix_hash).not.toContain(sha1(pwd).slice(5));
  });

  it("the re-check settles each row and emails a breached one", async () => {
    use(slow);
    const hit = email("recheck-hit");
    const miss = email("recheck-miss");
    await checkBreached("later found breached", { recheckFor: hit, deadlineMs: 20 });
    await checkBreached("never breached at all", { recheckFor: miss, deadlineMs: 20 });
    await db.exec`UPDATE breach_rechecks SET due_at = now() WHERE email IN (${hit}, ${miss})`;
    use(corpus("later found breached").f);
    const r = await runBreachRechecks();
    expect(r.breached).toBeGreaterThanOrEqual(1);
    const left = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM breach_rechecks WHERE email IN (${hit}, ${miss})`;
    expect(left?.n).toBe(0);
  });
});

describe("Property 3: the Platform Minimum on every route that sets a password", () => {
  it("sign-up accepts 8 characters, refuses a common or breached password with the policy message", async () => {
    use(corpus("breached-pass-1").f);
    expect((await register(email("eight"), "k9#vQ2!x")).status).toBe("verification_sent");
    await expect(register(email("seven"), "k9#vQ2!")).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await expect(register(email("common"), "Password123")).rejects.toMatchObject({
      code: "invalid_argument",
      message: "This password is too common — choose another",
    });
    await expect(register(email("breached"), "breached-pass-1")).rejects.toMatchObject({
      code: "invalid_argument",
      message: BREACHED_MESSAGE,
    });
  });

  it("an existing address with a breached password gets the same refusal (no enumeration)", async () => {
    use(corpus("breached-pass-2").f);
    const address = email("exists-breached");
    await identity.createUser({
      email: address,
      name: "Existing Person",
      password: null,
      givenName: "Existing",
      familyName: "Person",
    });
    await expect(register(address, "breached-pass-2")).rejects.toMatchObject({
      message: BREACHED_MESSAGE,
    });
    await expect(register(email("new-breached"), "breached-pass-2")).rejects.toMatchObject({
      message: BREACHED_MESSAGE,
    });
  });

  it("Better Auth's own sign-up route runs the same rule (called server-side: over HTTP it is refused, see unproven-access.test.ts)", async () => {
    use(corpus().f);
    await expect(
      getAuth().api.signUpEmail({
        body: { email: email("direct"), name: "Direct Caller", password: "qwertyuiop" },
      }),
    ).rejects.toMatchObject({ body: { code: "PASSWORD_TOO_COMMON" } });
  });

  it("reset refuses a breached password without consuming the token", async () => {
    use(corpus("breached-pass-3").f);
    const address = email("reset-breach");
    const signedUp = await register(address, "an original passphrase");
    await clickVerificationLink(address, cookiePair(signedUp.setCookie));
    await identity.forgotPassword({ email: address });
    const token = new URLSearchParams(new URL(devOutboxEntry(address)!.url).hash.slice(1)).get(
      "token",
    )!;
    await expect(
      identity.resetPassword({ token, newPassword: "breached-pass-3" }),
    ).rejects.toMatchObject({ code: "invalid_argument", message: BREACHED_MESSAGE });
    expect(await identity.resetPassword({ token, newPassword: "a fresh new passphrase" })).toEqual({
      status: "password_reset",
    });
  });

  it("change-password runs the rule for a Bearer caller too, not only for a cookie session (SI-2)", async () => {
    use(corpus("breached-pass-4").f);
    const address = email("bearer-change");
    const signedUp = await register(address, "an original passphrase");
    await clickVerificationLink(address, cookiePair(signedUp.setCookie));
    const user = (await db.queryRow<{
      id: string;
    }>`SELECT id FROM "user" WHERE email = ${address}`)!;
    const session = (await getAuth().$context.then((c) =>
      c.internalAdapter.createSession(user.id),
    ))!;
    const headers = new Headers({ authorization: `Bearer ${session.token}` });
    // The header alone names the session (no cookie): the rule still applies.
    await expect(
      getAuth().api.changePassword({
        body: { currentPassword: "an original passphrase", newPassword: "breached-pass-4" },
        headers,
      }),
    ).rejects.toMatchObject({ body: { code: "PASSWORD_BREACHED" } });
    await expect(
      getAuth().api.changePassword({
        body: { currentPassword: "an original passphrase", newPassword: "qwertyuiop" },
        headers,
      }),
    ).rejects.toMatchObject({ body: { code: "PASSWORD_TOO_COMMON" } });
    // A good password still goes through.
    await getAuth().api.changePassword({
      body: { currentPassword: "an original passphrase", newPassword: "a brand new passphrase" },
      headers,
    });
  });

  it("answers the effective rule (the platform one, for a visitor or an unknown token)", async () => {
    const platform = { minLength: 8, maxLength: 128, breachCheck: true };
    expect(await identity.passwordPolicy({})).toEqual(platform);
    expect(await identity.passwordPolicy({ token: "not-a-real-token" })).toEqual(platform);
  });
});
