import { request } from "@playwright/test";
import { createHmac, randomBytes, randomInt, randomUUID } from "node:crypto";

import { ApiClient, type ApiResponse } from "../support/api-client";
import { ACE, API_URL, ELITE } from "../support/env";
import { test as harness } from "../support/fixtures";
import type { Severity } from "../support/findings";
import { PERSONAS, sessionFor } from "../support/personas";
import { expectThat, list, rec, str, want, type Ctx, type Match } from "./foundation";
import { confirmBody } from "#__tests__/support/one-time-link";

/*
 * auth: sign-in, sessions and sign-out end to end (`/auth/*`, Better Auth's surface mounted by
 * services/platform/identity/accounts, plus the identity endpoints a session is used with). identity.test
 * covers who-am-I and the public pre-sign-in endpoints; support.test covers the operator gate
 * and its TOTP step-up. This file is the session lifecycle itself.
 *
 *   1  sessions        a session works, a bad one never does, the API never echoes the token
 *                      (Better Auth's own get-session / list-sessions return it to its owner)
 *   2  sign-out        ends that session only; a second sign-out is harmless; a JWT minted from
 *                      it can no longer switch academy
 *   3  many sessions   two devices are independent; "sign out everywhere else" keeps this one;
 *                      a member ends their own other session, never someone else's
 *   4  password        right, wrong, unknown address (same answer), odd input, cookie flags
 *   5  email link      neutral answer, single use, tampered link, link to another site
 *   6  academies       switching, a stranger academy, the per-request hint, two tabs
 *   7  second factor   what a session without one may not do; turning it on needs the password;
 *                      a password sign-in with TOTP on is only pending until the code
 *   8  abuse           forged headers, origin and CSRF checks, oversized and malformed bodies
 *
 * Shared personas are never signed out, revoked or changed. Every session a scenario uses is its
 * own (`POST /dev/sign-in`, local only) and is signed out and its request context disposed when
 * the scenario ends, passed or skipped (the `kit` fixture below). Anything account-wide (sign out
 * everywhere else, revoke a session, two-step on / off, wrong passwords, step-up) runs on a
 * THROWAWAY account `auth-e2e-<random>@example.test`, made for that scenario through the real
 * sign-up (`POST /signup/account` with a random password, then the emailed verification link from
 * the local outbox) and asked for deletion afterwards (`POST /identity/me/deletion`, which ends
 * its sessions; the erase job removes it after 30 days). Each throwaway sign-up names its own
 * test-net address in `CF-Connecting-IP`, so the local per-network sign-up allowance (20 an hour,
 * shared with the owner's own sign-ups on a backend with no Cloudflare in front) is never used up.
 * Email-link scenarios each ask for a link to an address of their own (the link makes the account).
 *
 * [password] scenarios sign the seeded coach in with ACADEMORIX_DEMO_PASSWORD and are skipped
 * without it; the value is read from the environment only and never written or logged. Throwaway
 * passwords are random per scenario and never leave the test. Throttling is not here: every sign-in
 * limit is off on a local backend (better-auth.ts `enabled: !isLocal()`), so it has unit tests
 * (auth-rate-limit.test.ts, sign-in-lockout.test.ts) and a staging-only check in
 * packages/academorix/cli/src/core/scripts/api/auth-e2e.sh --rate <url>.
 *
 * Not covered here (too costly, or it needs shared state):
 *   - password reset: the link is single use and revokes every session (the local outbox keeps
 *     verify / magic links only, so the reset link cannot be read back);
 *   - a deleted account is refused at sign-in (`refuseDeletedAccount`);
 *   - session fixation (a session id chosen before sign-in surviving it);
 *   - academy API keys (`Bearer amx_…`) against list-sessions / revoke-other-sessions / two-factor,
 *     switch-tenant's 412 and the tenant hint: minting a key needs `settings.tenant.edit` in an
 *     academy, i.e. a write to a shared demo academy (identity's api-keys.test.ts has the key's
 *     own refusals);
 *   - throttling and lockout (local limits are off; see above).
 *
 * Seen and accepted: with TOTP on, the password step still sends a `set-auth-token` (Better Auth's
 * bearer after-hook runs before two-factor's, which then deletes that session in the same
 * request). The scenario checks the token is dead; reordering the plugins would drop the header.
 */

const svc = "identity";
const PASSWORD = process.env.ACADEMORIX_DEMO_PASSWORD ?? "";
/** Better Auth checks the Origin against the trusted list and takes no idempotency key. */
const TRUSTED_ORIGIN = "http://localhost:3000";
const AUTH = { idempotencyKey: false, headers: { Origin: TRUSTED_ORIGIN } } as const;
const EVIL = "https://evil.example";
const ctxOf = (endpoint: string, persona: string, severity?: Severity): Ctx => ({
  service: svc,
  endpoint,
  persona,
  ...(severity ? { severity } : {}),
});

const coach = PERSONAS.coach;
const owner = PERSONAS.owner;

/** An address of its own for one scenario: it has no account until a link or sign-up makes one. */
const newAddress = (): string => `auth-e2e-${randomUUID().slice(0, 12)}@example.test`;
/** A test-net (RFC 2544) client address for one throwaway sign-up; see the header. */
const testNetIp = (): string => `198.18.${randomInt(256)}.${randomInt(1, 255)}`;
const pathOf = (url: string): string => {
  const u = new URL(url);
  return `${u.pathname}${u.search}`;
};
/**
 * ACA-2199: an emailed link is consumed only by `POST /auth/links/confirm` (a GET of it answers a page). This is
 * the app's JSON confirm: Better Auth's own verify answer (redirect, cookie, `set-auth-token`) comes back as is.
 */
const confirmLink = (c: ApiClient, url: string): Promise<ApiResponse> =>
  c.post("/auth/links/confirm", confirmBody(url), AUTH);

/** The token part of a Better Auth session token as `set-auth-token` / a cookie carries it. */
const tokenOf = (signed: string | undefined): string =>
  signed ? (decodeURIComponent(signed).split(".")[0] ?? "") : "";

interface Minted {
  token: string;
  c: ApiClient;
  userId: string;
}
interface Throwaway {
  email: string;
  password: string;
}

async function rawClient(token: string | null, label: string): Promise<ApiClient> {
  return new ApiClient(await request.newContext({ baseURL: API_URL }), label, token);
}

/** The last verification / magic link the local outbox holds for `email` ("" when none). */
async function outboxUrl(c: ApiClient, email: string): Promise<string> {
  const res = await c.get("/dev/signup-outbox", { query: { email } });
  return str(rec(rec(res.json).entry).url);
}

/**
 * Everything one scenario opens, closed when it ends (passed, failed or skipped): every session
 * it made is signed out, every throwaway account asked for deletion, every context disposed.
 */
class Kit {
  private readonly clients: ApiClient[] = [];
  private readonly tokens = new Set<string>();
  private readonly accounts = new Set<string>();

  /** A client with `token` (or none); signed out (when it holds a session) and disposed later. */
  async client(token: string | null, label: string): Promise<ApiClient> {
    const c = await rawClient(token, label);
    this.clients.push(c);
    return c;
  }

  /** A client made elsewhere (personas.sessionFor), closed with the rest. */
  adopt(c: ApiClient): ApiClient {
    this.clients.push(c);
    return c;
  }

  /** A session token a sign-in handed back (`set-auth-token`): signed out at the end. */
  keep(signed: string | undefined): string {
    const t = tokenOf(signed);
    if (t) this.tokens.add(t);
    return t;
  }

  /** An account this scenario made (a link opened for a new address): deleted at the end. */
  own(email: string): string {
    this.accounts.add(email);
    return email;
  }

  /** A fresh private session for `email` (local `POST /dev/sign-in`). */
  async mint(email: string, secondFactor = false): Promise<Minted> {
    const anon = await rawClient(null, "mint");
    const res = await anon.post("/dev/sign-in", { email, secondFactor });
    await anon.dispose();
    const token = str(rec(res.json).token);
    if (!token)
      throw new Error(`dev sign-in failed: ${res.status} ${res.errorCode ?? res.code ?? ""}`);
    return { token, c: await this.client(token, email), userId: str(rec(res.json).userId) };
  }

  /** A new verified account with a random password, made through the real sign-up. */
  async throwaway(): Promise<Throwaway> {
    const email = this.own(newAddress());
    const password = `Aa1-${randomBytes(18).toString("base64url")}`;
    const c = await this.client(null, "sign-up");
    const res = await c.post(
      "/signup/account",
      {
        email,
        password,
        firstName: "Auth",
        lastName: "Check",
        locale: "en",
        callbackURL: "http://localhost:4200/",
      },
      { headers: { "CF-Connecting-IP": testNetIp() } },
    );
    if (!res.ok)
      throw new Error(`throwaway sign-up failed: ${res.status} ${res.errorCode ?? res.code ?? ""}`);
    const url = await outboxUrl(c, email);
    if (!url) throw new Error("throwaway sign-up: no verification link in the local outbox");
    const opened = await confirmLink(c, url);
    if (opened.status >= 400 || /error=/i.test(opened.headers.location ?? ""))
      throw new Error(`throwaway verification link refused: ${opened.status}`);
    return { email, password };
  }

  async close(): Promise<string[]> {
    const problems: string[] = [];
    for (const c of this.clients) {
      await c.post("/auth/sign-out", {}, AUTH).catch(() => undefined);
    }
    for (const t of this.tokens) {
      const c = await rawClient(t, "close");
      await c.post("/auth/sign-out", {}, AUTH).catch(() => undefined);
      await c.dispose();
    }
    for (const email of this.accounts) {
      const anon = await rawClient(null, "close");
      try {
        const minted = await anon.post("/dev/sign-in", { email });
        const token = str(rec(minted.json).token);
        if (!token) continue; // the link was never opened: no account was made
        const c = await rawClient(token, "close");
        const gone = await c.post("/identity/me/deletion", {});
        if (!gone.ok) problems.push(`deleting a throwaway account: ${gone.status}`);
        await c.dispose();
      } finally {
        await anon.dispose();
      }
    }
    for (const c of this.clients) await c.dispose().catch(() => undefined);
    return problems;
  }
}

const test = harness.extend<{ kit: Kit }>({
  // oxlint-disable-next-line no-empty-pattern -- Playwright fixtures must destructure their first argument
  kit: async ({}, provide, testInfo) => {
    const kit = new Kit();
    await provide(kit);
    const problems = await kit.close();
    if (problems.length)
      testInfo.annotations.push({ type: "cleanup-failed", description: problems.join("; ") });
  },
});

const me = (c: ApiClient): Promise<ApiResponse> => c.get("/identity/me");
const session = (c: ApiClient): Promise<ApiResponse> => c.get("/auth/get-session", AUTH);
const signOut = (c: ApiClient): Promise<ApiResponse> => c.post("/auth/sign-out", {}, AUTH);
const signIn = (c: ApiClient, email: unknown, password: unknown): Promise<ApiResponse> =>
  c.post("/auth/sign-in/email", { email, password }, AUTH);
const noSession = (s: ApiResponse): boolean =>
  s.status === 401 || s.json === null || s.text === "null" || s.text === "";

/** `want` plus the refusal's machine code (Better Auth's `code`, or the service's stable code). */
function wantCode(res: ApiResponse, m: Match, code: string, ctx: Ctx, why: string): ApiResponse {
  want(res, m, ctx, why);
  expectThat(
    res,
    res.code === code || res.errorCode === code,
    ctx,
    `${why}: code ${code} (got ${res.errorCode ?? res.code ?? "none"})`,
    ctx.severity ?? "wrong-status",
  );
  return res;
}

/** RFC 4648 base32 (an authenticator URI's `secret`). */
function base32(s: string): Buffer {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const out: number[] = [];
  let bits = 0;
  let value = 0;
  for (const ch of s.replace(/=+$/, "").toUpperCase()) {
    const i = alphabet.indexOf(ch);
    if (i < 0) throw new Error("the authenticator secret is not base32");
    value = ((value << 5) | i) & 0xffff;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** The current RFC 6238 code (SHA-1, 6 digits, 30 s) for an `otpauth://` URI. Never logged. */
function totp(uri: string, at = Date.now()): string {
  const key = base32(new URL(uri).searchParams.get("secret") ?? "");
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const h = createHmac("sha1", key).update(counter).digest();
  const o = h[h.length - 1]! & 15;
  const n = ((h[o]! & 127) << 24) | (h[o + 1]! << 16) | (h[o + 2]! << 8) | h[o + 3]!;
  return String(n % 1_000_000).padStart(6, "0");
}

/** The member's academies by name → id. */
async function tenantsOf(c: ApiClient): Promise<Record<string, string>> {
  return Object.fromEntries(
    list(rec((await me(c)).json).memberships).map((m) => {
      const t = rec(rec(m).tenant);
      return [str(t.name), str(t.id)];
    }),
  );
}

/** A cookie session for `email` in a context of its own, made by opening an emailed link. */
async function linkSession(kit: Kit, email: string): Promise<ApiClient | null> {
  const p = await kit.client(null, `link ${email}`);
  const asked = await p.post("/auth/sign-in/magic-link", { email, callbackURL: "/" }, AUTH);
  if (!asked.ok) return null;
  const url = await outboxUrl(p, email);
  if (!url) return null;
  await confirmLink(p, url);
  return p;
}

// --- 1 sessions ------------------------------------------------------------------------------
test.describe("1 sessions", () => {
  test("a fresh session is accepted by Better Auth and by the API, which never echoes it", async ({
    kit,
  }) => {
    const { c, token } = await kit.mint(coach);
    const s = want(await session(c), 200, ctxOf("auth", "coach"), "get-session");
    const body = rec(s.json);
    expectThat(s, str(rec(body.user).email) === coach, ctxOf("auth", "coach"), "session.user");
    expectThat(
      s,
      !("password" in rec(body.user)) && !/"password"\s*:/.test(s.text),
      ctxOf("auth", "coach"),
      "get-session never carries a password field",
      "isolation",
    );
    const m = want(await me(c), 200, ctxOf("me", "coach"), "identity/me with the same token");
    expectThat(
      m,
      !m.text.includes(token),
      ctxOf("me", "coach"),
      "identity/me never echoes the session token",
      "isolation",
    );
    const sec = want(
      await c.get("/identity/me/security"),
      200,
      ctxOf("security", "coach"),
      "me/security",
    );
    expectThat(
      sec,
      !sec.text.includes(token),
      ctxOf("security", "coach"),
      "me/security never echoes the session token",
      "isolation",
    );
  });

  test("no credentials: Better Auth says no session, the API says 401", async ({ kit }) => {
    const anon = await kit.client(null, "anon");
    const s = want(await session(anon), 200, ctxOf("auth", "anon"), "anon");
    expectThat(
      s,
      s.json === null || s.text === "null" || s.text === "",
      ctxOf("auth", "anon"),
      "anonymous get-session is empty",
      "isolation",
    );
    want(await me(anon), 401, ctxOf("me", "anon"), "anonymous me");
  });

  const BAD: [string, (t: string) => string][] = [
    ["a random string", () => "not-a-token"],
    ["the token cut short", (t) => t.slice(0, -4)],
    ["the token with one character changed", (t) => t.slice(0, -1) + (t.endsWith("a") ? "b" : "a")],
    [
      "the token in another case",
      (t) => (t === t.toUpperCase() ? t.toLowerCase() : t.toUpperCase()),
    ],
    ["the token twice", (t) => `${t}${t}`],
    ["an empty bearer", () => ""],
    ["a very long bearer", () => "x".repeat(8192)],
    ["sql-shaped text", () => "' OR 1=1 --"],
  ];
  for (const [what, forge] of BAD) {
    test(`a bad bearer is 401: ${what}`, async ({ kit }) => {
      const anon = await kit.client(null, "anon");
      const { token } = await kit.mint(coach);
      const res = await anon.get("/identity/me", {
        headers: { Authorization: `Bearer ${forge(token)}` },
      });
      want(res, 401, ctxOf("me", "forged"), what);
    });
  }

  test("the token is not accepted in the address", async ({ kit }) => {
    const anon = await kit.client(null, "anon");
    const { token } = await kit.mint(coach);
    for (const q of ["token", "access_token", "authorization", "bearer"])
      want(
        await anon.get("/identity/me", { query: { [q]: token } }),
        401,
        ctxOf("me", "query"),
        `?${q}=`,
      );
  });
});

// --- 2 sign-out ------------------------------------------------------------------------------
test.describe("2 sign-out", () => {
  test("sign-out ends the session at once, everywhere", async ({ kit }) => {
    const { c } = await kit.mint(coach);
    want(await me(c), 200, ctxOf("me", "coach"), "before sign-out");
    want(await signOut(c), 200, ctxOf("auth", "coach"), "sign-out");
    want(await me(c), 401, ctxOf("me", "coach"), "the API after sign-out");
    const s = await session(c);
    expectThat(
      s,
      noSession(s),
      ctxOf("auth", "coach"),
      "Better Auth after sign-out has no session",
      "isolation",
    );
    want(
      await c.post("/identity/switch-tenant", { tenantId: "ten_x" }),
      401,
      ctxOf("switchTenant", "coach"),
      "a write after sign-out",
    );
  });

  test("a second sign-out and an anonymous sign-out are answered, never a 5xx", async ({ kit }) => {
    const anon = await kit.client(null, "anon");
    const { c } = await kit.mint(coach);
    want(await signOut(c), 200, ctxOf("auth", "coach"), "first");
    want(await signOut(c), [200, 400, 401], ctxOf("auth", "coach"), "second sign-out");
    want(await signOut(anon), [200, 400, 401], ctxOf("auth", "anon"), "anonymous sign-out");
  });

  test("a JWT minted from a session cannot switch academy once that session is signed out", async ({
    kit,
  }) => {
    const s = await kit.mint(coach);
    const elite = (await tenantsOf(s.c))[ELITE];
    test.skip(!elite, "the coach is not in the demo academy");
    const t = want(await s.c.get("/auth/token", AUTH), 200, ctxOf("auth", "coach"), "/auth/token");
    const jwt = str(rec(t.json).token);
    expectThat(t, jwt.split(".").length === 3, ctxOf("auth", "coach"), "/auth/token is a JWT");
    want(await signOut(s.c), 200, ctxOf("auth", "coach"), "sign-out");
    const j = await kit.client(jwt, "jwt");
    wantCode(
      await j.post("/identity/switch-tenant", { tenantId: elite }),
      401,
      "identity_session_has_ended_sign_in_again",
      ctxOf("switchTenant", "coach", "isolation"),
      "switch-tenant with the JWT of a signed-out session",
    );
  });
});

// --- 3 many sessions -------------------------------------------------------------------------
test.describe("3 many sessions", () => {
  const sessionId = async (c: ApiClient): Promise<string> =>
    str(rec(rec((await session(c)).json).session).id);

  test("two devices are independent sessions", async ({ kit }) => {
    const a = await kit.mint(coach);
    const b = await kit.mint(coach);
    expectThat(
      await me(a.c),
      a.token !== b.token,
      ctxOf("devSignIn", "coach"),
      "each sign-in gets its own token",
      "isolation",
    );
    const [idA, idB] = [await sessionId(a.c), await sessionId(b.c)];
    const listed = want(
      await a.c.get("/auth/list-sessions", AUTH),
      200,
      ctxOf("auth", "coach"),
      "list-sessions",
    );
    const ids = new Set(list(listed.json).map((x) => str(rec(x).id)));
    expectThat(
      listed,
      !!idA && !!idB && idA !== idB && ids.has(idA) && ids.has(idB),
      ctxOf("auth", "coach"),
      "both devices' sessions are listed, by their own ids",
    );
    want(await signOut(a.c), 200, ctxOf("auth", "coach"), "sign out device A");
    want(await me(a.c), 401, ctxOf("me", "coach"), "A is out");
    want(await me(b.c), 200, ctxOf("me", "coach"), "B still works");
  });

  test("sign out everywhere else keeps this session and ends the others", async ({ kit }) => {
    const t = await kit.throwaway();
    const a = await kit.mint(t.email);
    const b = await kit.mint(t.email);
    want(
      await a.c.post("/auth/revoke-other-sessions", {}, AUTH),
      200,
      ctxOf("auth", "throwaway"),
      "revoke-other-sessions",
    );
    want(await me(a.c), 200, ctxOf("me", "throwaway"), "this session stays");
    want(await me(b.c), 401, ctxOf("me", "throwaway"), "the other session is ended");
  });

  test("a member ends their own other session, never another member's", async ({ kit }) => {
    const t = await kit.throwaway();
    const v1 = await kit.mint(t.email);
    const v2 = await kit.mint(t.email);
    const other = await kit.mint(coach);
    want(
      await other.c.post("/auth/revoke-session", { token: v1.token }, AUTH),
      [200, 400, 401, 403, 404],
      ctxOf("auth", "coach"),
      "revoking a stranger's token is answered",
    );
    want(
      await me(v1.c),
      200,
      ctxOf("me", "throwaway", "isolation"),
      "the session survives another member's revoke",
    );
    // Positive control: the same request from the session's own member works.
    want(
      await v1.c.post("/auth/revoke-session", { token: v2.token }, AUTH),
      200,
      ctxOf("auth", "throwaway"),
      "revoking my own other session",
    );
    want(await me(v2.c), 401, ctxOf("me", "throwaway"), "my other session is ended");
    want(await me(v1.c), 200, ctxOf("me", "throwaway"), "the session that asked stays");
  });
});

// --- 4 password ------------------------------------------------------------------------------
test.describe("4 password", () => {
  test("the right password signs in and the token works [password]", async ({ kit }) => {
    test.skip(!PASSWORD, "ACADEMORIX_DEMO_PASSWORD is not set");
    const anon = await kit.client(null, "anon");
    const res = want(await signIn(anon, coach, PASSWORD), 200, ctxOf("auth", "coach"), "sign-in");
    const token = kit.keep(res.headers["set-auth-token"] ?? str(rec(res.json).token));
    expectThat(res, !!token, ctxOf("auth", "coach"), "sign-in hands back a session token");
    expectThat(
      res,
      !res.text.includes(PASSWORD),
      ctxOf("auth", "coach"),
      "the password is not echoed",
      "isolation",
    );
    want(await me(await kit.client(token, coach)), 200, ctxOf("me", "coach"), "me with it");
  });

  test("the address is matched whatever its case or padding [password]", async ({ kit }) => {
    test.skip(!PASSWORD, "ACADEMORIX_DEMO_PASSWORD is not set");
    const anon = await kit.client(null, "anon");
    const upper = want(
      await signIn(anon, coach.toUpperCase(), PASSWORD),
      200,
      ctxOf("auth", "coach"),
      "upper case",
    );
    kit.keep(upper.headers["set-auth-token"]);
    const padded = await signIn(anon, `  ${coach} `, PASSWORD);
    kit.keep(padded.headers["set-auth-token"]);
    want(padded, [200, 400, 401], ctxOf("auth", "coach"), "a padded address is answered");
  });

  test("a password sign-in sets an HttpOnly, SameSite=Lax, host-only session cookie", async ({
    kit,
  }) => {
    const t = await kit.throwaway();
    const browser = await kit.client(null, "browser");
    const res = want(
      await signIn(browser, t.email, t.password),
      200,
      ctxOf("auth", "throwaway"),
      "password sign-in",
    );
    kit.keep(res.headers["set-auth-token"]);
    const cookie =
      (res.headers["set-cookie"] ?? "")
        .split("\n")
        .map((l) => l.trim())
        .find((l) => /^(__Secure-)?better-auth\.session_token=/.test(l)) ?? "";
    const attrs = cookie
      .split(";")
      .slice(1)
      .map((a) => a.trim().toLowerCase());
    const c = ctxOf("auth", "throwaway", "isolation");
    expectThat(res, !!cookie, c, "the sign-in sets the session cookie", "isolation");
    expectThat(res, attrs.includes("httponly"), c, "the session cookie is HttpOnly", "isolation");
    expectThat(
      res,
      attrs.includes("samesite=lax"),
      c,
      "the session cookie is SameSite=Lax",
      "isolation",
    );
    expectThat(res, attrs.includes("path=/"), c, "the session cookie has Path=/", "isolation");
    expectThat(
      res,
      !attrs.some((a) => a.startsWith("domain=")),
      c,
      "locally the session cookie is host-only (no Domain)",
      "isolation",
    );
  });

  test("a wrong password and an unknown address get the same answer", async ({ kit }) => {
    // A throwaway with a real password, so "wrong password" is never "no password at all".
    const t = await kit.throwaway();
    const anon = await kit.client(null, "anon");
    const wrong = await signIn(anon, t.email, `wrong-${randomUUID()}`);
    const unknown = await signIn(anon, newAddress(), `wrong-${randomUUID()}`);
    want(wrong, 401, ctxOf("auth", "anon"), "wrong password");
    want(unknown, 401, ctxOf("auth", "anon"), "unknown address");
    expectThat(
      wrong,
      wrong.text === unknown.text,
      ctxOf("auth", "anon"),
      "the two refusals are word-for-word the same (no way to tell an account exists)",
      "isolation",
    );
  });

  const ODD: [string, unknown, unknown][] = [
    ["no password", coach, undefined],
    ["an empty password", coach, ""],
    ["a number as the password", coach, 12345678],
    ["an object as the password", coach, { $ne: "" }],
    ["a 10,000 character password", coach, "p".repeat(10_000)],
    ["no address", undefined, "whatever-123456"],
    ["an address that is not an email", "not-an-email", "whatever-123456"],
    ["an array as the address", [coach], "whatever-123456"],
  ];
  for (const [what, email, password] of ODD) {
    test(`odd input is refused cleanly: ${what}`, async ({ kit }) => {
      const anon = await kit.client(null, "anon");
      want(await signIn(anon, email, password), "4xx", ctxOf("auth", "anon"), what);
    });
  }

  test("malformed JSON is refused cleanly", async ({ kit }) => {
    const anon = await kit.client(null, "anon");
    const res = await anon.call("POST", "/auth/sign-in/email", { ...AUTH, rawBody: '{"email":' });
    want(res, "4xx", ctxOf("auth", "anon"), "malformed body");
  });
});

// --- 5 email link ----------------------------------------------------------------------------
test.describe("5 email link", () => {
  // Opening a link sets a session cookie on the context that opens it, so each scenario uses a
  // private context, and an address of its own (the link makes its account; deleted afterwards).
  const ask = (c: ApiClient, email: string, callbackURL = "/"): Promise<ApiResponse> =>
    c.post("/auth/sign-in/magic-link", { email, callbackURL }, AUTH);
  const refusedLink = (r: ApiResponse): boolean =>
    r.status >= 400 || /error=/i.test(r.headers.location ?? "");

  test("the link signs in once and never again", async ({ kit }) => {
    const link = await kit.client(null, "link");
    const who = kit.own(newAddress());
    const asked = want(await ask(link, who), 200, ctxOf("auth", "link"), "ask for a link");
    const url = await outboxUrl(link, who);
    expectThat(asked, !!url, ctxOf("signupOutbox", "link"), "the link reached the local outbox");
    // ACA-2199: opening the link (a mail scanner, a preview) answers its page and signs nobody in.
    const opened = await link.get(pathOf(url), AUTH);
    want(opened, 200, ctxOf("auth", "link"), "opening the link answers its page");
    expectThat(
      opened,
      !opened.headers["set-auth-token"] && noSession(await session(link)),
      ctxOf("auth", "link"),
      "opening the link (GET) signs nobody in",
      "isolation",
    );
    const first = await confirmLink(link, url);
    want(first, [200, 302], ctxOf("auth", "link"), "the link is accepted");
    expectThat(
      first,
      !refusedLink(first),
      ctxOf("auth", "link"),
      "the first use does not land on an error",
    );
    const s = await session(link);
    expectThat(
      s,
      str(rec(rec(s.json).user).email) === who,
      ctxOf("auth", "link"),
      "the first use signed this browser in as the link's address",
    );
    const second = await kit.client(null, "link again");
    const again = await confirmLink(second, url);
    expectThat(
      again,
      refusedLink(again),
      ctxOf("auth", "link"),
      "the same link a second time is refused",
      "isolation",
    );
    expectThat(
      again,
      !again.headers["set-auth-token"],
      ctxOf("auth", "link"),
      "a reused link hands out no session",
      "isolation",
    );
    const none = await session(second);
    expectThat(
      none,
      noSession(none),
      ctxOf("auth", "link"),
      "the browser that reused the link is not signed in",
      "isolation",
    );
  });

  test("a tampered link is refused and gives no session", async ({ kit }) => {
    const link = await kit.client(null, "link");
    const who = kit.own(newAddress());
    want(await ask(link, who), 200, ctxOf("auth", "link"), "ask for a link");
    const url = new URL(await outboxUrl(link, who));
    const token = url.searchParams.get("token") ?? "";
    url.searchParams.set("token", token.slice(0, -1) + (token.endsWith("a") ? "b" : "a"));
    const res = await confirmLink(link, url.toString());
    want(res, [200, 302, 400, 401, 403], ctxOf("auth", "link"), "a tampered link is answered");
    expectThat(
      res,
      !res.headers["set-auth-token"] && refusedLink(res),
      ctxOf("auth", "link"),
      "a tampered link is refused",
      "isolation",
    );
    const s = await session(link);
    expectThat(s, noSession(s), ctxOf("auth", "link"), "no session after it", "isolation");
  });

  test("a link cannot send the member to another site afterwards", async ({ kit }) => {
    const link = await kit.client(null, "link");
    const who = kit.own(newAddress());
    const res = await ask(link, who, `${EVIL}/steal`);
    if (res.status === 403)
      wantCode(
        res,
        403,
        "INVALID_CALLBACK_URL",
        ctxOf("auth", "link", "isolation"),
        "a foreign callbackURL is refused",
      );
    else {
      want(res, 200, ctxOf("auth", "link", "isolation"), "a foreign callbackURL: 403 or 200");
      const url = await outboxUrl(link, who);
      expectThat(
        res,
        !!url && !decodeURIComponent(url).includes("evil.example"),
        ctxOf("auth", "link"),
        "accepted, the emailed link exists and does not name the foreign callbackURL",
        "isolation",
      );
    }
  });

  test("a known and an unknown address get the same answer", async ({ kit }) => {
    const link = await kit.client(null, "link");
    const known = want(await ask(link, PERSONAS.frontDesk), 200, ctxOf("auth", "anon"), "known");
    const unknown = want(await ask(link, newAddress()), 200, ctxOf("auth", "anon"), "unknown");
    expectThat(
      known,
      known.text === unknown.text,
      ctxOf("auth", "anon"),
      "asking for a link never says whether the address has an account",
      "isolation",
    );
  });
});

// --- 6 academies -----------------------------------------------------------------------------
test.describe("6 academies", () => {
  /** In Elite only (the coach and the guardian are in both demo academies). */
  const outsider = PERSONAS.frontDesk;

  test("switching academy changes the session, and only that session", async ({ kit }) => {
    const a = await kit.mint(owner);
    const b = await kit.mint(owner);
    const ids = await tenantsOf(a.c);
    test.skip(!ids[ACE] || !ids[ELITE], "the owner is not in both demo academies");
    want(
      await a.c.post("/identity/switch-tenant", { tenantId: ids[ELITE] }),
      "2xx",
      ctxOf("switchTenant", "owner"),
      "tab A to Elite",
    );
    want(
      await b.c.post("/identity/switch-tenant", { tenantId: ids[ACE] }),
      "2xx",
      ctxOf("switchTenant", "owner"),
      "tab B to Ace",
    );
    const ma = await me(a.c);
    const mb = await me(b.c);
    expectThat(
      ma,
      rec(ma.json).activeTenantId === ids[ELITE],
      ctxOf("me", "owner", "isolation"),
      "tab A is still in Elite after tab B switched",
      "isolation",
    );
    expectThat(
      mb,
      rec(mb.json).activeTenantId === ids[ACE],
      ctxOf("me", "owner"),
      "tab B is in Ace",
    );
  });

  test("an academy the member is not in answers not found, exactly like one that does not exist", async ({
    kit,
  }) => {
    const o = await kit.mint(owner);
    const ace = (await tenantsOf(o.c))[ACE];
    const k = await kit.mint(outsider);
    test.skip(
      !ace || !!(await tenantsOf(k.c))[ACE],
      "needs an academy the front desk member is not in",
    );
    const before = rec((await me(k.c)).json).activeTenantId;
    const stranger = await k.c.post("/identity/switch-tenant", { tenantId: ace });
    const missing = await k.c.post("/identity/switch-tenant", {
      tenantId: "ten_00000000000000000000000000",
    });
    want(
      stranger,
      404,
      ctxOf("switchTenant", "frontDesk", "isolation"),
      "a real academy the front desk member is not in",
    );
    expectThat(
      stranger,
      stranger.status === missing.status && stranger.code === missing.code,
      ctxOf("switchTenant", "frontDesk"),
      "a stranger academy and a missing one answer alike (no existence leak)",
      "isolation",
    );
    const after = await me(k.c);
    expectThat(
      after,
      rec(after.json).activeTenantId === before,
      ctxOf("me", "frontDesk"),
      "the active academy is unchanged after a refused switch",
      "isolation",
    );
    for (const bad of ["", "elite", "ten_", "usr_01m79bphbjes69qx98msqhnwba", "../ten_x", 42, null])
      want(
        await k.c.post("/identity/switch-tenant", { tenantId: bad }),
        "4xx",
        ctxOf("switchTenant", "frontDesk"),
        `tenantId ${JSON.stringify(bad)}`,
      );
  });

  test("the per-request academy hint is honoured only for the member's own academies", async ({
    kit,
  }) => {
    const o = await sessionFor(owner, (await kit.mint(owner)).token, ELITE);
    kit.adopt(o.client);
    const k = await sessionFor(outsider, (await kit.mint(outsider)).token, ELITE);
    kit.adopt(k.client);
    const ids = await tenantsOf(o.client);
    test.skip(!ids[ACE], "the owner is not in Ace");
    // Positive control: the hint does move a member who belongs to the hinted academy.
    const hinted = want(
      await o.client.get("/identity/me", { headers: { "X-Tenant-Hint": ids[ACE]! } }),
      200,
      ctxOf("me", "owner"),
      "owner with a hint for their other academy",
    );
    expectThat(
      hinted,
      rec(hinted.json).activeTenantId === ids[ACE],
      ctxOf("me", "owner"),
      "the hint moves the owner's request to Ace",
    );
    const plain = await me(o.client);
    expectThat(
      plain,
      rec(plain.json).activeTenantId === o.tenantId,
      ctxOf("me", "owner"),
      "without the hint the owner's session stays in Elite (the hint is per request)",
    );
    const forged = want(
      await k.client.get("/identity/me", { headers: { "X-Tenant-Hint": ids[ACE]! } }),
      200,
      ctxOf("me", "frontDesk"),
      "front desk with a hint for a stranger academy still gets an answer",
    );
    expectThat(
      forged,
      rec(forged.json).activeTenantId === k.tenantId,
      ctxOf("me", "frontDesk", "isolation"),
      "a hint for a stranger academy falls back to the session's academy",
      "isolation",
    );
    want(
      await k.client.get("/identity/me", {
        headers: { "X-Tenant-Hint": "'; drop table tenant; --" },
      }),
      200,
      ctxOf("me", "frontDesk"),
      "a junk hint is ignored",
    );
  });
});

// --- 7 second factor -------------------------------------------------------------------------
test.describe("7 second factor", () => {
  test("a session without a second factor cannot do the operator's work", async ({ kit }) => {
    const plain = await kit.mint(owner, false);
    for (const p of [
      "/support/operator/health",
      "/support/operator/flags",
      "/support/operator/grants",
      "/support/operator/payments",
    ])
      want(
        await plain.c.get(p),
        "denied",
        ctxOf("operator", "owner", "isolation"),
        `${p} for an academy owner`,
      );
    const sec = want(
      await plain.c.get("/identity/me/security"),
      200,
      ctxOf("security", "owner"),
      "me/security",
    );
    expectThat(
      sec,
      !/secret|backupCodes"\s*:\s*\[/.test(sec.text),
      ctxOf("security", "owner"),
      "me/security never lists a secret or the backup codes",
      "isolation",
    );
  });

  test("a member with no second factor cannot step up: identity_step_up_no_factor", async ({
    kit,
  }) => {
    // A throwaway: step-up has a per-user budget (5 per 15 min) a shared persona must keep.
    const t = await kit.throwaway();
    const s = await kit.mint(t.email);
    wantCode(
      await s.c.post("/identity/me/step-up", { code: "000000" }),
      412,
      "identity_step_up_no_factor",
      ctxOf("stepUp", "throwaway", "isolation"),
      "a step-up with a code but no factor turned on",
    );
  });

  test("two-step codes are refused without the pending sign-in they belong to", async ({ kit }) => {
    const anon = await kit.client(null, "anon");
    for (const p of ["/auth/two-factor/verify-totp", "/auth/two-factor/verify-backup-code"]) {
      const res = wantCode(
        await anon.post(p, { code: "000000" }, AUTH),
        401,
        "INVALID_TWO_FACTOR_COOKIE",
        ctxOf("auth", "anon"),
        `${p} with no pending sign-in`,
      );
      expectThat(
        res,
        !res.headers["set-auth-token"],
        ctxOf("auth", "anon"),
        `${p} hands out no session`,
        "isolation",
      );
    }
  });

  test("turning two-step on or off needs the password, not just a session", async ({ kit }) => {
    const t = await kit.throwaway();
    const s = await kit.mint(t.email);
    for (const p of ["/auth/two-factor/enable", "/auth/two-factor/disable"])
      wantCode(
        await s.c.post(p, { password: `wrong-${randomUUID()}` }, AUTH),
        400,
        "INVALID_PASSWORD",
        ctxOf("auth", "throwaway", "isolation"),
        `${p} with a wrong password`,
      );
    want(await me(s.c), 200, ctxOf("me", "throwaway"), "the session is untouched by the refusals");
  });

  test("with TOTP on, a password sign-in is only pending until the code", async ({ kit }) => {
    const t = await kit.throwaway();
    const s = await kit.mint(t.email);
    const on = want(
      await s.c.post("/auth/two-factor/enable", { password: t.password }, AUTH),
      200,
      ctxOf("auth", "throwaway"),
      "two-factor/enable with the password",
    );
    const uri = str(rec(on.json).totpURI);
    expectThat(
      on,
      uri.startsWith("otpauth://") && list(rec(on.json).backupCodes).length > 0,
      ctxOf("auth", "throwaway"),
      "enable answers an authenticator URI and backup codes",
    );
    const confirmed = want(
      await s.c.post("/auth/two-factor/verify-totp", { code: totp(uri) }, AUTH),
      200,
      ctxOf("auth", "throwaway"),
      "the first code turns two-step on",
    );
    kit.keep(confirmed.headers["set-auth-token"]);

    const browser = await kit.client(null, "browser");
    const pending = want(
      await signIn(browser, t.email, t.password),
      200,
      ctxOf("auth", "throwaway"),
      "the password step",
    );
    expectThat(
      pending,
      rec(pending.json).twoFactorRedirect === true,
      ctxOf("auth", "throwaway"),
      "the password step answers twoFactorRedirect",
      "isolation",
    );
    // Better Auth's bearer plugin runs its after-hook before two-factor's (plugin order in
    // better-auth.ts), so the password step still sends a `set-auth-token` naming the session the
    // two-factor hook then deletes in the same request. It must be dead: no usable session yet.
    const handed = kit.keep(pending.headers["set-auth-token"]);
    if (handed)
      want(
        await me(await kit.client(handed, "pending token")),
        401,
        ctxOf("me", "throwaway", "isolation"),
        "the token the password step sends names no live session",
      );
    want(
      await me(browser),
      401,
      ctxOf("me", "throwaway", "isolation"),
      "the pending two-step cookie is not a session for the API",
    );
    const none = await session(browser);
    expectThat(
      none,
      noSession(none),
      ctxOf("auth", "throwaway"),
      "Better Auth has no session while the code is pending",
      "isolation",
    );
    const done = want(
      await browser.post("/auth/two-factor/verify-totp", { code: totp(uri) }, AUTH),
      200,
      ctxOf("auth", "throwaway"),
      "the code completes the sign-in",
    );
    kit.keep(done.headers["set-auth-token"]);
    want(await me(browser), 200, ctxOf("me", "throwaway"), "after the code the session works");
  });
});

// --- 8 abuse ---------------------------------------------------------------------------------
test.describe("8 abuse", () => {
  test("headers a client sends cannot make it someone else", async ({ kit }) => {
    const anon = await kit.client(null, "anon");
    const k = await kit.mint(coach);
    const ownerId = (await kit.mint(owner)).userId;
    const forged: Record<string, string>[] = [
      { "X-User-Id": ownerId },
      { "X-Encore-Auth-Uid": ownerId },
      { "X-Forwarded-User": owner },
      { "X-Impersonate": ownerId },
      {
        Cookie:
          "better-auth.session_token=forged.value; __Secure-better-auth.session_token=forged.value",
      },
    ];
    for (const h of forged) {
      const asCoach = await k.c.get("/identity/me", { headers: h });
      expectThat(
        asCoach,
        str(rec(rec(asCoach.json).user).email) === coach,
        ctxOf("me", "coach", "isolation"),
        `${Object.keys(h)[0]} does not change who the caller is`,
        "isolation",
      );
      want(
        await anon.get("/identity/me", { headers: h }),
        401,
        ctxOf("me", "anon", "isolation"),
        `${Object.keys(h)[0]} alone is not a session`,
      );
    }
  });

  test("a sign-in asked from an untrusted site is refused: INVALID_ORIGIN", async ({ kit }) => {
    const anon = await kit.client(null, "anon");
    // A relative callbackURL, so only the Origin can be what is refused.
    const res = await anon.post(
      "/auth/sign-in/magic-link",
      { email: newAddress(), callbackURL: "/" },
      { idempotencyKey: false, headers: { Origin: EVIL } },
    );
    wantCode(
      res,
      403,
      "INVALID_ORIGIN",
      ctxOf("auth", "anon", "isolation"),
      "magic link asked from evil.example",
    );
  });

  test("CSRF: a cookie session cannot be used from a foreign site on a Better Auth write", async ({
    kit,
  }) => {
    const t = await kit.throwaway();
    const browser = await kit.client(null, "browser");
    kit.keep(
      want(await signIn(browser, t.email, t.password), 200, ctxOf("auth", "throwaway"), "sign-in")
        .headers["set-auth-token"],
    );
    wantCode(
      await browser.post(
        "/auth/sign-out",
        {},
        { idempotencyKey: false, headers: { Origin: EVIL } },
      ),
      403,
      "INVALID_ORIGIN",
      ctxOf("auth", "throwaway", "isolation"),
      "sign-out with the cookie from evil.example",
    );
    const s = await session(browser);
    expectThat(
      s,
      str(rec(rec(s.json).user).email) === t.email,
      ctxOf("auth", "throwaway", "isolation"),
      "the cookie session survives the cross-site sign-out",
      "isolation",
    );
    want(await me(browser), 200, ctxOf("me", "throwaway"), "the API still accepts the cookie");
  });

  test("CSRF: a cookie session cannot switch academy from a foreign site with a text/plain body", async ({
    kit,
  }) => {
    // A private cookie session for the owner (an emailed link opened in its own context).
    const browser = await linkSession(kit, owner);
    test.skip(!browser, "no local email link for the owner");
    const c = browser!;
    const ids = await tenantsOf(c);
    test.skip(!ids[ACE] || !ids[ELITE], "the owner is not in both demo academies");
    // Positive control: the same cookie session switches when the request is a normal one.
    want(
      await c.post(
        "/identity/switch-tenant",
        { tenantId: ids[ELITE] },
        { headers: { Origin: TRUSTED_ORIGIN } },
      ),
      200,
      ctxOf("switchTenant", "owner"),
      "a same-site JSON switch with the cookie",
    );
    const attack = await c.call("POST", "/identity/switch-tenant", {
      // What a cross-site form or no-cors fetch can send: no Idempotency-Key, no JSON type.
      rawBody: JSON.stringify({ tenantId: ids[ACE] }),
      idempotencyKey: false,
      headers: { "content-type": "text/plain", Origin: EVIL },
    });
    want(
      attack,
      "4xx",
      ctxOf("switchTenant", "owner", "isolation"),
      "a cross-site text/plain switch with the cookie is refused",
    );
    const after = await me(c);
    expectThat(
      after,
      rec(after.json).activeTenantId === ids[ELITE],
      ctxOf("me", "owner", "isolation"),
      "the session is still in Elite after the cross-site attempt",
      "isolation",
    );
  });

  test("oversized and wrong-typed bodies are refused, never a 5xx", async ({ kit }) => {
    const anon = await kit.client(null, "anon");
    const big = await anon.call("POST", "/auth/sign-in/email", {
      ...AUTH,
      rawBody: JSON.stringify({ email: coach, password: "x", pad: "y".repeat(2_000_000) }),
    });
    want(big, "4xx", ctxOf("auth", "anon"), "a 2 MB sign-in body");
    for (const raw of ["[]", "null", '"text"', "{", ""]) {
      const res = await anon.call("POST", "/auth/sign-in/email", { ...AUTH, rawBody: raw });
      want(res, "4xx", ctxOf("auth", "anon"), `body ${JSON.stringify(raw)}`);
    }
  });

  test("the local-only sign-in helper never makes an account", async ({ kit }) => {
    const anon = await kit.client(null, "anon");
    // /dev/* must be `not_found` outside local; here we only check it never hands a session to
    // an address that has no account.
    want(
      await anon.post("/dev/sign-in", { email: newAddress() }),
      404,
      ctxOf("devSignIn", "anon"),
      "dev sign-in for an unknown address",
    );
  });
});
