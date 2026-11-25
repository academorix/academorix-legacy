/* oxlint-disable vitest/no-disabled-tests -- typed sign-in code not mounted on launch; see ACA-2246 */
import { createHash } from "node:crypto";

import type * as LogModule from "encore.dev/log";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { identity } from "~encore/clients";

import { envConfig } from "../../lib/env-config";
import { operatorFactorPresent } from "../../lib/support-access";
import { testSlug } from "../../lib/testing";
import { resolveAuth } from "./auth";
import { getAuth } from "./better-auth";
import { db } from "./db";
import {
  hashBrowserValue,
  hashSignInCode,
  SIGN_IN_CODE_NETWORK_LIMIT,
  signInCodePlugin,
} from "./sign-in-code";
import {
  CODE_BROWSER_COOKIE,
  codeBrowserIdentifier,
  codeIdentifier,
  INVALID_CODE,
  SIGN_IN_CODE_LENGTH,
  SIGN_IN_CODE_TRIES,
  SIGN_IN_CODE_TTL_SECONDS,
} from "./sign-in-code-rule";

/*
 * The typed sign-in code (R1-07), end to end against Better Auth and the real database: one
 * request (the magic link's), one email with the link and the code, either one signs in and then
 * retires the other, five wrong tries kill the code, expiry and reuse are refused, and a code
 * never creates an account. No secret is needed: the mail is read from the local dev outbox
 * (ResendApiKey is unset in tests) and nothing here calls a provider. The invite-only and
 * rate-limit halves live in sign-in-code-closed.test.ts and auth-rate-limit.test.ts.
 */

// Everything the service logs while these tests run: the code, the link and the address must
// never be in it.
const logged: unknown[][] = [];
vi.mock("encore.dev/log", async (importOriginal) => {
  const real = await importOriginal<typeof LogModule>();
  const keep = (...a: unknown[]) => void logged.push(a);
  return { ...real, info: keep, warn: keep, error: keep, debug: keep };
});

const CALLBACK = "http://localhost:3200/sign-in";
const BROWSER =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";
const email = (label: string) => `${testSlug(label)}@example.test`;

/** An existing, verified account (an invited member), passwordless. */
async function member(label: string): Promise<string> {
  const address = email(label);
  await identity.createUser({
    email: address,
    name: "Layla Haddad",
    password: null,
    givenName: "Layla",
    familyName: "Haddad",
  });
  await db.exec`UPDATE "user" SET "emailVerified" = true WHERE email = ${address}`;
  return address;
}

/** The asking browser's cookie (F46) from an answer, as a request's `cookie` header. */
const browserCookie = (headers: Headers): string =>
  headers
    .getSetCookie()
    .filter((c) => c.includes(CODE_BROWSER_COOKIE))
    .map((c) => c.split(";")[0])
    .join("; ");

/** Each address's browser: the cookie its latest request set. */
const browserOf = new Map<string, string>();

/** The sign-in link request, as the console sends it; returns what the one email carried. */
async function request(address: string) {
  const { headers } = await getAuth().api.signInMagicLink({
    body: { email: address, callbackURL: CALLBACK },
    headers: new Headers(),
    returnHeaders: true,
  });
  browserOf.set(address, browserCookie(headers));
  const { entry } = await identity.signupOutbox({ email: address });
  return entry;
}

/** Type the code in the address's browser (or in `cookie`'s; "" is a browser with none). */
const signInWithCode = (address: string, otp: string, cookie = browserOf.get(address) ?? "") =>
  // @ts-expect-error -- signInEmailOTP is not mounted on launch (CTO, 25 Nov); see ACA-2246
  getAuth().api.signInEmailOTP({
    body: { email: address, otp },
    headers: new Headers({ "user-agent": BROWSER, ...(cookie ? { cookie } : {}) }),
  });

const tokenOf = (url: string) => new URL(url).searchParams.get("token")!;

const openLink = (url: string) =>
  getAuth().api.magicLinkVerify({
    query: { token: tokenOf(url) },
    headers: new Headers({ "user-agent": BROWSER }),
  });

const wrongCode = (code: string) => (code === "000000" ? "000001" : "000000");

async function codeRows(address: string): Promise<{ value: string; ttlMs: number }[]> {
  return db.rawQueryAll<{ value: string; ttlMs: number }>(
    `SELECT value, (EXTRACT(EPOCH FROM "expiresAt" - "createdAt") * 1000)::int AS "ttlMs"
       FROM verification WHERE identifier = $1`,
    codeIdentifier(address),
  );
}

async function linkRows(address: string): Promise<number> {
  const rows = await db.rawQueryAll<{ n: number }>(
    `SELECT count(*)::int AS n FROM verification
      WHERE identifier LIKE 'magic-link:%'
        AND CASE WHEN left(value, 1) = '{' THEN lower(value::jsonb ->> 'email') END = $1`,
    address,
  );
  return rows[0]?.n ?? 0;
}

beforeEach(() => {
  logged.length = 0;
});

// typed sign-in code not mounted on launch (CTO: launch identity wins, 25 Nov); see ACA-2246
describe.skip("one request, one email with the link and the code", () => {
  it("the magic-link request mails the link and a six-digit code together", async () => {
    const address = await member("both");
    const entry = await request(address);
    expect(entry?.kind).toBe("magic_link");
    expect(entry?.code).toMatch(new RegExp(`^\\d{${SIGN_IN_CODE_LENGTH}}$`));
    expect(new URL(entry!.url).searchParams.get("token")).toBeTruthy();
    // The same single request stored both credentials.
    expect(await linkRows(address)).toBe(1);
    expect(await codeRows(address)).toHaveLength(1);
  });

  it("stores only a keyed hash of the code, ten minutes, no wrong tries yet", async () => {
    const address = await member("stored");
    const entry = await request(address);
    const [row, ...rest] = await codeRows(address);
    expect(rest).toEqual([]);
    expect(row!.value).toBe(`${await hashSignInCode(entry!.code!)}:0`);
    // Not the code, and not the bare SHA-256 either (a million values reverse in a second).
    expect(row!.value).not.toContain(entry!.code!);
    const bare = createHash("sha256").update(entry!.code!).digest("base64url");
    expect(row!.value).not.toContain(bare);
    expect(Math.abs(row!.ttlMs - SIGN_IN_CODE_TTL_SECONDS * 1000)).toBeLessThan(5_000);
  });

  it("a new request replaces the code (one live code per address)", async () => {
    const address = await member("replace");
    const first = await request(address);
    await new Promise((r) => setTimeout(r, 1100));
    let second = await request(address);
    // One time in a million the new code is the old digits: ask again, so the old one differs.
    while (second!.code === first!.code) second = await request(address);
    expect(await codeRows(address)).toHaveLength(1);
    await expect(signInWithCode(address, first!.code!)).rejects.toMatchObject({
      body: { code: "INVALID_OTP" },
    });
    expect((await signInWithCode(address, second!.code!)).token).toBeTruthy();
  });
});

// typed sign-in code not mounted on launch (CTO: launch identity wins, 25 Nov); see ACA-2246
describe.skip("signing in with the code", () => {
  it("makes a normal browser session, with history, no second factor and no app client", async () => {
    const address = await member("happy");
    const entry = await request(address);
    const signedIn = await signInWithCode(address, entry!.code!);
    expect(signedIn.token).toBeTruthy();

    const session = await db.queryRow<{
      id: string;
      userId: string;
      secondFactor: string | null;
      secondFactorAt: Date | null;
      client: string | null;
    }>`SELECT id, "userId", "secondFactor", "secondFactorAt", client
         FROM session WHERE token = ${signedIn.token}`;
    expect(session).toMatchObject({ secondFactor: null, secondFactorAt: null, client: null });

    // The sign-in history row and the remembered device, as for a link sign-in.
    const history = await db.queryRow<{ browser: string | null; os: string | null }>`
      SELECT browser, os FROM sign_in_events WHERE session_id = ${session!.id}`;
    expect(history).toEqual({ browser: "Safari", os: "macOS" });
    const device = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM known_devices WHERE user_id = ${session!.userId}`;
    expect(device?.n).toBe(1);
  });

  it("is single use: the same code answers invalid the second time", async () => {
    const address = await member("reuse");
    const entry = await request(address);
    await signInWithCode(address, entry!.code!);
    await expect(signInWithCode(address, entry!.code!)).rejects.toMatchObject({
      body: { code: "INVALID_OTP" },
    });
    expect(await codeRows(address)).toEqual([]);
  });

  it("five wrong tries kill the code; the right one then is refused too", async () => {
    const address = await member("tries");
    const entry = await request(address);
    for (let i = 0; i < SIGN_IN_CODE_TRIES; i++)
      await expect(signInWithCode(address, wrongCode(entry!.code!))).rejects.toMatchObject({
        body: { code: "INVALID_OTP" },
      });
    // The row survives with the count, then the next try deletes it whatever it carries. The
    // answer is the same one as for a wrong code (nothing tells "dead" from "wrong").
    await expect(signInWithCode(address, entry!.code!)).rejects.toMatchObject({
      status: "BAD_REQUEST",
      body: INVALID_CODE,
    });
    expect(await codeRows(address)).toEqual([]);
    await expect(signInWithCode(address, entry!.code!)).rejects.toMatchObject({
      body: INVALID_CODE,
    });
    // A new request makes a new, working code.
    const fresh = await request(address);
    expect((await signInWithCode(address, fresh!.code!)).token).toBeTruthy();
  });

  it("four wrong tries then the right code still signs in", async () => {
    const address = await member("fourth");
    const entry = await request(address);
    for (let i = 0; i < SIGN_IN_CODE_TRIES - 1; i++)
      await expect(signInWithCode(address, wrongCode(entry!.code!))).rejects.toMatchObject({
        body: { code: "INVALID_OTP" },
      });
    expect((await signInWithCode(address, entry!.code!)).token).toBeTruthy();
  });

  it("an expired code answers expired", async () => {
    const address = await member("expired");
    const entry = await request(address);
    await db.exec`
      UPDATE verification SET "expiresAt" = now() - interval '1 second'
      WHERE identifier = ${codeIdentifier(address)}`;
    // Expired reads as invalid too (an address with no code gets the same answer).
    await expect(signInWithCode(address, entry!.code!)).rejects.toMatchObject({
      status: "BAD_REQUEST",
      body: INVALID_CODE,
    });
    expect(await codeRows(address)).toEqual([]);
  });

  it("an address's code does not work for another address", async () => {
    const a = await member("owner-a");
    const b = await member("owner-b");
    const entry = await request(a);
    // The wrong-address try fails (b's own code is another value) and costs b one try only.
    // One time in a million b's code is a's digits: ask again, so they differ.
    let other = (await request(b))!.code;
    while (other === entry!.code) other = (await request(b))!.code;
    await expect(signInWithCode(b, entry!.code!)).rejects.toMatchObject({
      body: { code: "INVALID_OTP" },
    });
    expect((await signInWithCode(a, entry!.code!)).token).toBeTruthy();
  });

  it("a member who must use a second factor gets a session with none, as after a link", async () => {
    const viaCode = await member("factor-code");
    const viaLink = await member("factor-link");
    await db.exec`UPDATE "user" SET "twoFactorEnabled" = true WHERE email IN (${viaCode}, ${viaLink})`;

    const codeSession = await signInWithCode(viaCode, (await request(viaCode))!.code!);
    const linkSession = await openLink((await request(viaLink))!.url);
    const rows = await db.rawQueryAll<{ secondFactor: string | null; secondFactorAt: Date | null }>(
      `SELECT "secondFactor", "secondFactorAt" FROM session WHERE token = ANY($1::text[])`,
      [codeSession.token, linkSession?.token].filter(Boolean),
    );
    expect(rows.length).toBeGreaterThanOrEqual(1);
    for (const r of rows) expect(r).toEqual({ secondFactor: null, secondFactorAt: null });

    // What every service sees: no second factor proved, so step-up and operator rules ask for one.
    const auth = await resolveAuth({ authorization: `Bearer ${codeSession.token}` });
    expect(auth.secondFactor).toBeNull();
    expect(auth.secondFactorAt).toBeNull();
    // So an operator signing in with a code has no operator authority (criterion 5.3), as with a link.
    expect(
      operatorFactorPresent({ operator: true, actingFor: null, secondFactor: auth.secondFactor }),
    ).toBe(false);
  });
});

// typed sign-in code not mounted on launch (CTO: launch identity wins, 25 Nov); see ACA-2246
describe.skip("the link still works; the code retires the link, never the other way round", () => {
  it("opening the link (a person, or a mail scanner) signs in and leaves the code good", async () => {
    // The lead's decision (18 Nov): a link opened by something else must not delete the code,
    // or people behind a scanning mail gateway could not sign in at all.
    const address = await member("link-first");
    const entry = await request(address);
    await openLink(entry!.url);
    const session = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM session s JOIN "user" u ON u.id = s."userId"
       WHERE u.email = ${address}`;
    expect(session?.n).toBe(1);
    expect(await codeRows(address)).toHaveLength(1);
    // The person types the code and signs in too.
    await signInWithCode(address, entry!.code!);
    const after = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM session s JOIN "user" u ON u.id = s."userId"
       WHERE u.email = ${address}`;
    expect(after?.n).toBe(2);
  });

  it("signing in with the code makes the link useless (and any earlier link of the address)", async () => {
    const address = await member("code-first");
    const earlier = await request(address);
    await new Promise((r) => setTimeout(r, 1100));
    const entry = await request(address);
    expect(await linkRows(address)).toBe(2);
    await signInWithCode(address, entry!.code!);
    expect(await linkRows(address)).toBe(0);
    // Opening the link now is the invalid-token redirect, and creates no second session.
    for (const url of [entry!.url, earlier!.url])
      await expect(openLink(url)).rejects.toMatchObject({ status: "FOUND" });
    const sessions = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM session s JOIN "user" u ON u.id = s."userId"
       WHERE u.email = ${address}`;
    expect(sessions?.n).toBe(1);
  });

  it("retiring never touches another address's link or code", async () => {
    const a = await member("keep-a");
    const b = await member("keep-b");
    const entryA = await request(a);
    await request(b);
    await signInWithCode(a, entryA!.code!);
    expect(await linkRows(b)).toBe(1);
    expect(await codeRows(b)).toHaveLength(1);
  });
});

// typed sign-in code not mounted on launch (CTO: launch identity wins, 25 Nov); see ACA-2246
describe.skip("an address with no account", () => {
  it("gets the link alone (sign-up is open under test) and the code never creates an account", async () => {
    const address = email("stranger");
    await getAuth().api.signInMagicLink({
      body: { email: address, name: "New Person", callbackURL: CALLBACK },
      headers: new Headers(),
    });
    const entry = (await identity.signupOutbox({ email: address })).entry;
    expect(entry?.kind).toBe("magic_link");
    expect(entry?.code).toBeNull();
    expect(await codeRows(address)).toEqual([]);

    await expect(signInWithCode(address, "123456")).rejects.toMatchObject({
      body: { code: "INVALID_OTP" },
    });
    const user = await db.queryRow`SELECT 1 AS hit FROM "user" WHERE email = ${address}`;
    expect(user).toBeNull();
  });

  it("an unknown address and a known one with no pending code answer the same", async () => {
    const known = await member("nopending");
    const ask = async (a: string) =>
      signInWithCode(a, "123456").then(
        () => null,
        (e: { status?: unknown; body?: unknown }) => ({ status: e.status, body: e.body }),
      );
    expect(await ask(email("nobody"))).toEqual(await ask(known));
  });
});

// typed sign-in code not mounted on launch (CTO: launch identity wins, 25 Nov); see ACA-2246
describe.skip("no way to tell a member from a stranger by the answers", () => {
  const outcome = (address: string, otp: string) =>
    signInWithCode(address, otp).then(
      () => "signed-in",
      (e: { status?: unknown; statusCode?: unknown; body?: unknown }) =>
        JSON.stringify({ status: e.status, statusCode: e.statusCode, body: e.body }),
    );

  it("six wrong tries, then an expired code: the same answers for a member and a stranger", async () => {
    const known = await member("oracle-known");
    await request(known);
    const stranger = email("oracle-stranger");
    await getAuth().api.signInMagicLink({
      body: { email: stranger, callbackURL: CALLBACK },
      headers: new Headers(),
    });
    // Better Auth alone answers the 6th try "too many attempts" for the member only.
    for (let i = 0; i < SIGN_IN_CODE_TRIES + 2; i++)
      expect(await outcome(known, "000000"), `try ${i + 1}`).toBe(
        await outcome(stranger, "000000"),
      );

    const known2 = await member("oracle-expired");
    await request(known2);
    await db.exec`
      UPDATE verification SET "expiresAt" = now() - interval '1 second'
      WHERE identifier = ${codeIdentifier(known2)}`;
    expect(await outcome(known2, "000000")).toBe(await outcome(email("oracle-nobody"), "000000"));
  });
});

// typed sign-in code not mounted on launch (CTO: launch identity wins, 25 Nov); see ACA-2246
describe.skip("the code works only in the browser that asked (F46)", () => {
  const ask = (address: string) =>
    getAuth().api.signInMagicLink({
      body: { email: address, callbackURL: CALLBACK },
      headers: new Headers(),
      returnHeaders: true,
    });

  it("every request sets the browser cookie the same way, member or stranger", async () => {
    const known = await member("browser-known");
    const answers = [await ask(known), await ask(email("browser-stranger"))];
    const cookies = answers.map((a) =>
      a.headers.getSetCookie().find((c) => c.includes(CODE_BROWSER_COOKIE)),
    );
    for (const c of cookies) {
      expect(c).toMatch(/HttpOnly/i);
      expect(c).toMatch(new RegExp(`Max-Age=${SIGN_IN_CODE_TTL_SECONDS}`, "i"));
    }
    // Same name and attributes, a different random value.
    const attrs = (c: string | undefined) => c!.split(";").slice(1).join(";");
    expect(attrs(cookies[0])).toBe(attrs(cookies[1]));
    expect(cookies[0]!.split(";")[0]).not.toBe(cookies[1]!.split(";")[0]);
  });

  it("stores only a keyed hash of the browser's value, for ten minutes", async () => {
    const address = await member("browser-stored");
    await request(address);
    const value = browserOf.get(address)!.split("=").slice(1).join("=");
    const row = await db.queryRow<{ value: string; ttlMs: number }>`
      SELECT value, (EXTRACT(EPOCH FROM "expiresAt" - "createdAt") * 1000)::int AS "ttlMs"
        FROM verification WHERE identifier = ${codeBrowserIdentifier(address)}`;
    expect(row!.value).toBe(hashBrowserValue(decodeURIComponent(value)));
    expect(row!.value).not.toContain(decodeURIComponent(value));
    expect(Math.abs(row!.ttlMs - SIGN_IN_CODE_TTL_SECONDS * 1000)).toBeLessThan(5_000);
  });

  it("the right code without the cookie is refused, and costs none of the five tries", async () => {
    const address = await member("browser-none");
    const entry = await request(address);
    for (let i = 0; i < SIGN_IN_CODE_TRIES + 2; i++)
      await expect(signInWithCode(address, entry!.code!, "")).rejects.toMatchObject({
        body: INVALID_CODE,
      });
    // Back in the browser that asked, the same code still signs in.
    expect((await signInWithCode(address, entry!.code!)).token).toBeTruthy();
  });

  it("another browser's cookie is refused, even one that asked for its own address", async () => {
    const victim = await member("browser-victim");
    const other = await member("browser-other");
    const entry = await request(victim);
    await request(other);
    await expect(signInWithCode(victim, entry!.code!, browserOf.get(other)!)).rejects.toMatchObject(
      { body: INVALID_CODE },
    );
    expect((await signInWithCode(victim, entry!.code!)).token).toBeTruthy();
  });

  it("a newer request from another browser moves the code there", async () => {
    const address = await member("browser-moved");
    await request(address);
    const first = browserOf.get(address)!;
    const second = await request(address);
    await expect(signInWithCode(address, second!.code!, first)).rejects.toMatchObject({
      body: INVALID_CODE,
    });
    expect((await signInWithCode(address, second!.code!)).token).toBeTruthy();
  });

  it("signing in with the code removes the binding", async () => {
    const address = await member("browser-used");
    const entry = await request(address);
    await signInWithCode(address, entry!.code!);
    const left = await db.queryRow`
      SELECT 1 AS hit FROM verification WHERE identifier = ${codeBrowserIdentifier(address)}`;
    expect(left).toBeNull();
  });
});

// typed sign-in code not mounted on launch (CTO: launch identity wins, 25 Nov); see ACA-2246
describe.skip("the plugin's other routes are off", () => {
  const post = (path: string, body: unknown, cookie = "") =>
    getAuth().handler(
      new Request(`${envConfig().apiBaseUrl}/auth${path}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "user-agent": BROWSER,
          ...(cookie ? { cookie } : {}),
        },
        body: JSON.stringify(body),
      }),
    );

  it("answers 404 for verify-email, password reset by code, email change and sending a code", async () => {
    const address = await member("routes");
    for (const [path, body] of [
      ["/email-otp/send-verification-otp", { email: address, type: "sign-in" }],
      ["/email-otp/check-verification-otp", { email: address, type: "sign-in", otp: "123456" }],
      ["/email-otp/verify-email", { email: address, otp: "123456" }],
      ["/email-otp/request-password-reset", { email: address }],
      ["/forget-password/email-otp", { email: address }],
      ["/email-otp/reset-password", { email: address, otp: "123456", password: "x".repeat(20) }],
      ["/email-otp/request-email-change", { newEmail: email("moved") }],
      ["/email-otp/change-email", { newEmail: email("moved"), otp: "123456" }],
    ] as const)
      expect((await post(path, body)).status, path).toBe(404);
    // The refused send route stored nothing.
    expect(await codeRows(address)).toEqual([]);
  });

  it("serves the sign-in route over HTTP, wrong code as 400 INVALID_OTP", async () => {
    const address = await member("http");
    await request(address);
    const res = await post(
      "/sign-in/email-otp",
      { email: address, otp: "000000" },
      browserOf.get(address),
    );
    expect([400, 403]).toContain(res.status);
    expect(["INVALID_OTP", "TOO_MANY_ATTEMPTS"]).toContain(
      ((await res.json()) as { code: string }).code,
    );
  });
});

// typed sign-in code not mounted on launch (CTO: launch identity wins, 25 Nov); see ACA-2246
describe.skip("limits and logs", () => {
  it("has its own per-network limit on the sign-in route, and no other route of the plugin", () => {
    const plugin = signInCodePlugin();
    const hits = (plugin.rateLimit ?? []).filter((r) => r.pathMatcher("/sign-in/email-otp"));
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject(SIGN_IN_CODE_NETWORK_LIMIT);
  });

  it("never logs the code, the link, its token or the address", async () => {
    const address = await member("quiet");
    const entry = await request(address);
    await expect(signInWithCode(address, wrongCode(entry!.code!))).rejects.toBeDefined();
    await signInWithCode(address, entry!.code!);
    const text = JSON.stringify(logged);
    for (const secret of [entry!.code!, entry!.url, tokenOf(entry!.url), address])
      expect(text).not.toContain(secret);
    expect(logged.length).toBeGreaterThan(0);
  });
});
