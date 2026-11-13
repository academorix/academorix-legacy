import { request } from "@playwright/test";
import { randomUUID } from "node:crypto";

import { ApiClient, asRecord, type ApiResponse } from "../support/api-client";
import { ACE, API_URL, ELITE } from "../support/env";
import { test } from "../support/fixtures";
import { PERSONAS, sessionFor } from "../support/personas";
import { expectThat, list, rec, str, want, type Ctx } from "./_foundation";

/*
 * auth: sign-in, sessions and sign-out end to end (`/auth/*`, Better Auth's surface mounted by
 * services/platform/identity, plus the identity endpoints a session is used with). identity.spec
 * covers who-am-I and the public pre-sign-in endpoints; support.spec covers the operator gate
 * and its TOTP step-up. This file is the session lifecycle itself.
 *
 *   1  sessions        a session works, a bad one never does, the token is not echoed back
 *   2  sign-out        ends that session only; a second sign-out is harmless
 *   3  many sessions   two devices are independent; "sign out everywhere else" keeps this one
 *   4  password        right, wrong, unknown address (same answer), odd input        [password]
 *   5  email link      neutral answer, single use, tampered link, link for a stranger
 *   6  academies       switching, a stranger academy, the per-request hint, two tabs
 *   7  second factor   what a session without one may not do
 *   8  abuse           forged headers, origin check, oversized and malformed bodies
 *
 * A successful sign-in sets a session cookie on the context that made it, so no scenario here
 * uses the shared anonymous client (it must stay anonymous for the other specs).
 * Every scenario mints its own sessions (`POST /dev/sign-in`, local only), so signing out here
 * never ends the shared persona sessions of the other specs. [password] scenarios need
 * ACADEMORIX_DEMO_PASSWORD (the value the world was seeded with) and are skipped without it; the
 * value is read from the environment only and never written or logged. Throttling is not here: every sign-in limit is off on a local
 * backend (better-auth.ts `enabled: !isLocal()`), so it has unit tests (auth-rate-limit.test.ts,
 * sign-in-lockout.test.ts) and a check against a deployed environment in
 * tools/scripts/auth-e2e.sh --rate <url>.
 */

const svc = "identity";
const PASSWORD = process.env.ACADEMORIX_DEMO_PASSWORD ?? "";
/** Better Auth checks the Origin against the trusted list and takes no idempotency key. */
const AUTH = { idempotencyKey: false, headers: { Origin: "http://localhost:3000" } } as const;
const ctxOf = (endpoint: string, persona: string): Ctx => ({ service: svc, endpoint, persona });

const coach = PERSONAS.coach;
const owner = PERSONAS.owner;

async function client(token: string | null, label: string): Promise<ApiClient> {
  return new ApiClient(await request.newContext({ baseURL: API_URL }), label, token);
}

/** A fresh private session for `email`: its bearer token and a client that sends it. */
async function mint(
  email: string,
  secondFactor = false,
): Promise<{ token: string; c: ApiClient; userId: string }> {
  const anon = await client(null, "anon");
  const res = await anon.post("/dev/sign-in", { email, secondFactor });
  await anon.dispose();
  const token = str(asRecord(res.json).token);
  if (!token) throw new Error(`dev sign-in as ${email} failed: ${res.status} ${res.code ?? ""}`);
  return { token, c: await client(token, email), userId: str(asRecord(res.json).userId) };
}

const me = (c: ApiClient): Promise<ApiResponse> => c.get("/identity/me");
const session = (c: ApiClient): Promise<ApiResponse> => c.get("/auth/get-session", AUTH);
const signOut = (c: ApiClient): Promise<ApiResponse> => c.post("/auth/sign-out", {}, AUTH);

// --- 1 sessions ------------------------------------------------------------------------------
test.describe("1 sessions", () => {
  test("a fresh session is accepted by Better Auth and by the API", async () => {
    const { c } = await mint(coach);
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
    want(await me(c), 200, ctxOf("me", "coach"), "identity/me with the same token");
    await signOut(c);
    await c.dispose();
  });

  test("no credentials: Better Auth says no session, the API says 401", async () => {
    const anon = await client(null, "anon");
    const s = want(await anon.get("/auth/get-session", AUTH), 200, ctxOf("auth", "anon"), "anon");
    expectThat(
      s,
      s.json === null || s.text === "null" || s.text === "",
      ctxOf("auth", "anon"),
      "anonymous get-session is empty",
      "isolation",
    );
    want(await anon.get("/identity/me"), 401, ctxOf("me", "anon"), "anonymous me");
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
    test(`a bad bearer is 401: ${what}`, async () => {
      const anon = await client(null, "anon");
      const { token, c } = await mint(coach);
      const res = await anon.get("/identity/me", {
        headers: { Authorization: `Bearer ${forge(token)}` },
      });
      want(res, 401, ctxOf("me", "forged"), what);
      await signOut(c);
      await c.dispose();
    });
  }

  test("the token is not accepted in the address", async () => {
    const anon = await client(null, "anon");
    const { token, c } = await mint(coach);
    for (const q of ["token", "access_token", "authorization", "bearer"])
      want(
        await anon.get("/identity/me", { query: { [q]: token } }),
        401,
        ctxOf("me", "query"),
        `?${q}=`,
      );
    await signOut(c);
    await c.dispose();
  });
});

// --- 2 sign-out ------------------------------------------------------------------------------
test.describe("2 sign-out", () => {
  test("sign-out ends the session at once, everywhere", async () => {
    const { c } = await mint(coach);
    want(await me(c), 200, ctxOf("me", "coach"), "before sign-out");
    want(await signOut(c), 200, ctxOf("auth", "coach"), "sign-out");
    want(await me(c), 401, ctxOf("me", "coach"), "the API after sign-out");
    const s = await session(c);
    expectThat(
      s,
      s.status === 401 || s.json === null || s.text === "null",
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
    await c.dispose();
  });

  test("a second sign-out and an anonymous sign-out do not fail", async () => {
    const anon = await client(null, "anon");
    const { c } = await mint(coach);
    want(await signOut(c), 200, ctxOf("auth", "coach"), "first");
    const again = await signOut(c);
    expectThat(
      again,
      again.status < 500,
      ctxOf("auth", "coach"),
      "second sign-out is not a 5xx",
      "5xx",
    );
    const none = await anon.post("/auth/sign-out", {}, AUTH);
    expectThat(
      none,
      none.status < 500,
      ctxOf("auth", "anon"),
      "anonymous sign-out is not a 5xx",
      "5xx",
    );
    await c.dispose();
  });
});

// --- 3 many sessions -------------------------------------------------------------------------
test.describe("3 many sessions", () => {
  test("two devices are independent sessions", async () => {
    const a = await mint(coach);
    const b = await mint(coach);
    expectThat(
      await me(a.c),
      a.token !== b.token,
      ctxOf("devSignIn", "coach"),
      "each sign-in gets its own token",
      "isolation",
    );
    const listed = want(
      await a.c.get("/auth/list-sessions", AUTH),
      200,
      ctxOf("auth", "coach"),
      "list-sessions",
    );
    expectThat(
      listed,
      list(listed.json).length >= 2,
      ctxOf("auth", "coach"),
      "both sessions are listed",
    );
    want(await signOut(a.c), 200, ctxOf("auth", "coach"), "sign out device A");
    want(await me(a.c), 401, ctxOf("me", "coach"), "A is out");
    want(await me(b.c), 200, ctxOf("me", "coach"), "B still works");
    await signOut(b.c);
    await a.c.dispose();
    await b.c.dispose();
  });

  test("sign out everywhere else keeps this session and ends the others", async () => {
    // The athlete persona: no other spec keeps a second private session for it open.
    const who = PERSONAS.athlete;
    const a = await mint(who);
    const b = await mint(who);
    const res = await a.c.post("/auth/revoke-other-sessions", {}, AUTH);
    want(res, 200, ctxOf("auth", "athlete"), "revoke-other-sessions");
    want(await me(a.c), 200, ctxOf("me", "athlete"), "this session stays");
    want(await me(b.c), 401, ctxOf("me", "athlete"), "the other session is ended");
    await signOut(a.c);
    await a.c.dispose();
    await b.c.dispose();
  });

  test("one member cannot end another member's session", async () => {
    const victim = await mint(owner);
    const other = await mint(coach);
    const res = await other.c.post("/auth/revoke-session", { token: victim.token }, AUTH);
    expectThat(
      res,
      res.status < 500,
      ctxOf("auth", "coach"),
      "revoking a stranger's token is not a 5xx",
      "5xx",
    );
    want(
      await me(victim.c),
      200,
      { ...ctxOf("me", "owner"), severity: "isolation" },
      "the owner's session survives a coach's revoke",
    );
    await signOut(victim.c);
    await signOut(other.c);
    await victim.c.dispose();
    await other.c.dispose();
  });
});

// --- 4 password ------------------------------------------------------------------------------
test.describe("4 password", () => {
  const signIn = (anon: ApiClient, email: string, password: unknown): Promise<ApiResponse> =>
    anon.post("/auth/sign-in/email", { email, password }, AUTH);

  test("the right password signs in and the token works", async () => {
    const anon = await client(null, "anon");
    test.skip(!PASSWORD, "ACADEMORIX_DEMO_PASSWORD is not set");
    const res = want(await signIn(anon, coach, PASSWORD), 200, ctxOf("auth", "coach"), "sign-in");
    const token = res.headers["set-auth-token"] ?? str(rec(res.json).token);
    expectThat(res, !!token, ctxOf("auth", "coach"), "sign-in hands back a session token");
    expectThat(
      res,
      !res.text.includes(PASSWORD),
      ctxOf("auth", "coach"),
      "the password is not echoed",
      "isolation",
    );
    const c = await client(decodeURIComponent(token).split(".")[0]!, coach);
    want(await me(c), 200, ctxOf("me", "coach"), "me with the password session");
    await signOut(c);
    await c.dispose();
  });

  test("the address is matched whatever its case or padding", async () => {
    const anon = await client(null, "anon");
    test.skip(!PASSWORD, "ACADEMORIX_DEMO_PASSWORD is not set");
    want(
      await signIn(anon, coach.toUpperCase(), PASSWORD),
      200,
      ctxOf("auth", "coach"),
      "upper case",
    );
    const padded = await signIn(anon, `  ${coach} `, PASSWORD);
    expectThat(
      padded,
      padded.status < 500,
      ctxOf("auth", "coach"),
      "a padded address is not a 5xx",
      "5xx",
    );
  });

  test("a wrong password and an unknown address get the same answer", async () => {
    const anon = await client(null, "anon");
    const wrong = await signIn(anon, coach, `wrong-${randomUUID()}`);
    const unknown = await signIn(
      anon,
      `e2e-${randomUUID().slice(0, 8)}@example.test`,
      `wrong-${randomUUID()}`,
    );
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
    test(`odd input is refused cleanly: ${what}`, async () => {
      const anon = await client(null, "anon");
      const res = await anon.post("/auth/sign-in/email", { email, password }, AUTH);
      want(res, "4xx", ctxOf("auth", "anon"), what);
    });
  }

  test("malformed JSON is refused cleanly", async () => {
    const anon = await client(null, "anon");
    const res = await anon.call("POST", "/auth/sign-in/email", { ...AUTH, rawBody: '{"email":' });
    want(res, "4xx", ctxOf("auth", "anon"), "malformed body");
  });
});

// --- 5 email link ----------------------------------------------------------------------------
test.describe("5 email link", () => {
  // Opening a link sets a session cookie on the context that opens it, so each scenario uses a
  // private context: the shared anonymous client must stay anonymous for the other specs.
  const ask = (anon: ApiClient, email: string): Promise<ApiResponse> =>
    anon.post("/auth/sign-in/magic-link", { email, callbackURL: "/" }, AUTH);
  const outbox = async (anon: ApiClient, email: string): Promise<string> =>
    str(rec(rec((await anon.get("/dev/signup-outbox", { query: { email } })).json).entry).url);
  const pathOf = (url: string): string => {
    const u = new URL(url);
    return `${u.pathname}${u.search}`;
  };

  test("the link signs in once and never again", async () => {
    const anon = await client(null, "link");
    const who = PERSONAS.guardian;
    want(await ask(anon, who), 200, ctxOf("auth", "guardian"), "ask for a link");
    const url = await outbox(anon, who);
    expectThat(
      await me(anon),
      !!url,
      ctxOf("signupOutbox", "guardian"),
      "the link reached the local outbox",
    );
    const first = await anon.get(pathOf(url), AUTH);
    expectThat(
      first,
      first.status === 302 || first.status === 200,
      ctxOf("auth", "guardian"),
      `the link is accepted (got ${first.status})`,
      "wrong-status",
    );
    expectThat(
      first,
      !/error=/i.test(first.headers.location ?? ""),
      ctxOf("auth", "guardian"),
      "the first use does not land on an error",
    );
    const second = await anon.get(pathOf(url), AUTH);
    const refused = second.status >= 400 || /error=/i.test(second.headers.location ?? "");
    expectThat(
      second,
      refused,
      ctxOf("auth", "guardian"),
      "the same link a second time is refused",
      "isolation",
    );
    expectThat(
      second,
      !second.headers["set-auth-token"],
      ctxOf("auth", "guardian"),
      "a reused link hands out no session",
      "isolation",
    );
  });

  test("a tampered link is refused and gives no session", async () => {
    const anon = await client(null, "link");
    const who = PERSONAS.guardian;
    want(await ask(anon, who), 200, ctxOf("auth", "guardian"), "ask for a link");
    const url = new URL(await outbox(anon, who));
    const token = url.searchParams.get("token") ?? "";
    url.searchParams.set("token", token.slice(0, -1) + (token.endsWith("a") ? "b" : "a"));
    const res = await anon.get(`${url.pathname}${url.search}`, AUTH);
    expectThat(res, res.status < 500, ctxOf("auth", "anon"), "a tampered link is not a 5xx", "5xx");
    expectThat(
      res,
      !res.headers["set-auth-token"] &&
        (res.status >= 400 || /error=/i.test(res.headers.location ?? "")),
      ctxOf("auth", "anon"),
      "a tampered link is refused",
      "isolation",
    );
  });

  test("a link cannot send the member to another site afterwards", async () => {
    const anon = await client(null, "link");
    const who = PERSONAS.guardian;
    const res = await anon.post(
      "/auth/sign-in/magic-link",
      { email: who, callbackURL: "https://evil.example/steal" },
      AUTH,
    );
    if (res.ok) {
      const url = await outbox(anon, who);
      expectThat(
        res,
        !decodeURIComponent(url).includes("evil.example"),
        ctxOf("auth", "guardian"),
        "a foreign callbackURL is not put in the emailed link",
        "isolation",
      );
    } else want(res, "4xx", ctxOf("auth", "guardian"), "a foreign callbackURL is refused");
  });

  test("a known and an unknown address get the same answer", async () => {
    const anon = await client(null, "link");
    const known = await ask(anon, PERSONAS.frontDesk);
    const unknown = await ask(anon, `e2e-${randomUUID().slice(0, 8)}@example.test`);
    expectThat(
      known,
      known.status === unknown.status && known.text === unknown.text,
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
  const tenantsOf = async (c: ApiClient): Promise<Record<string, string>> =>
    Object.fromEntries(
      list(rec((await me(c)).json).memberships).map((m) => {
        const t = rec(rec(m).tenant);
        return [str(t.name), str(t.id)];
      }),
    );

  test("switching academy changes the session, and only that session", async () => {
    const a = await mint(owner);
    const b = await mint(owner);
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
      { ...ctxOf("me", "owner"), severity: "isolation" },
      "tab A is still in Elite after tab B switched",
      "isolation",
    );
    expectThat(
      mb,
      rec(mb.json).activeTenantId === ids[ACE],
      ctxOf("me", "owner"),
      "tab B is in Ace",
    );
    await signOut(a.c);
    await signOut(b.c);
    await a.c.dispose();
    await b.c.dispose();
  });

  test("an academy the member is not in answers not found, exactly like one that does not exist", async () => {
    const o = await mint(owner);
    const ace = (await tenantsOf(o.c))[ACE];
    const k = await mint(outsider);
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
      { ...ctxOf("switchTenant", "frontDesk"), severity: "isolation" },
      "a real academy the front desk member is not in",
    );
    expectThat(
      stranger,
      stranger.status === missing.status && stranger.code === missing.code,
      ctxOf("switchTenant", "frontDesk"),
      "a stranger academy and a missing one answer alike (no existence leak)",
      "isolation",
    );
    expectThat(
      await me(k.c),
      rec((await me(k.c)).json).activeTenantId === before,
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
    await signOut(o.c);
    await signOut(k.c);
    await o.c.dispose();
    await k.c.dispose();
  });

  test("the per-request academy hint is honoured only for the member's own academies", async () => {
    const o = await sessionFor(owner, (await mint(owner)).token, ELITE);
    const ids = await tenantsOf(o.client);
    const k = await sessionFor(outsider, (await mint(outsider)).token, ELITE);
    test.skip(!ids[ACE], "the owner is not in Ace");
    const hinted = await o.client.get("/identity/me", { headers: { "X-Tenant-Hint": ids[ACE]! } });
    want(hinted, 200, ctxOf("me", "owner"), "owner with a hint for their other academy");
    const forged = await k.client.get("/identity/me", { headers: { "X-Tenant-Hint": ids[ACE]! } });
    want(
      forged,
      200,
      ctxOf("me", "frontDesk"),
      "front desk with a hint for a stranger academy still gets an answer",
    );
    expectThat(
      forged,
      rec(forged.json).activeTenantId === k.tenantId,
      { ...ctxOf("me", "frontDesk"), severity: "isolation" },
      "a hint for a stranger academy falls back to the session's academy",
      "isolation",
    );
    const junk = await k.client.get("/identity/me", {
      headers: { "X-Tenant-Hint": "'; drop table tenant; --" },
    });
    expectThat(
      junk,
      junk.status < 500,
      ctxOf("me", "frontDesk"),
      "a junk hint is not a 5xx",
      "5xx",
    );
    await signOut(o.client);
    await signOut(k.client);
  });
});

// --- 7 second factor -------------------------------------------------------------------------
test.describe("7 second factor", () => {
  test("a session without a second factor cannot do the operator's work or step up for free", async () => {
    const plain = await mint(owner, false);
    for (const p of [
      "/support/operator/health",
      "/support/operator/flags",
      "/support/operator/grants",
      "/support/operator/payments",
    ])
      want(
        await plain.c.get(p),
        "denied",
        { ...ctxOf("operator", "owner"), severity: "isolation" },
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
    const up = await plain.c.post("/identity/me/step-up", {});
    want(up, "4xx", ctxOf("stepUp", "owner"), "a step-up with nothing to prove it");
    await signOut(plain.c);
    await plain.c.dispose();
  });

  test("two-step codes are refused without the pending sign-in they belong to", async ({
    anon,
  }) => {
    for (const p of ["/auth/two-factor/verify-totp", "/auth/two-factor/verify-backup-code"]) {
      const res = await anon.post(p, { code: "000000" }, AUTH);
      want(res, "4xx", ctxOf("auth", "anon"), `${p} with no pending sign-in`);
      expectThat(
        res,
        !res.headers["set-auth-token"],
        ctxOf("auth", "anon"),
        `${p} hands out no session`,
        "isolation",
      );
    }
  });

  test("turning two-step on or off needs the password, not just a session", async () => {
    const s = await mint(PERSONAS.finance);
    for (const p of ["/auth/two-factor/enable", "/auth/two-factor/disable"]) {
      const res = await s.c.post(p, { password: `wrong-${randomUUID()}` }, AUTH);
      want(
        res,
        "4xx",
        { ...ctxOf("auth", "finance"), severity: "isolation" },
        `${p} with a wrong password`,
      );
    }
    await signOut(s.c);
    await s.c.dispose();
  });
});

// --- 8 abuse ---------------------------------------------------------------------------------
test.describe("8 abuse", () => {
  test("headers a client sends cannot make it someone else", async () => {
    const anon = await client(null, "anon");
    const k = await mint(coach);
    const ownerId = (await mint(owner)).userId;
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
        { ...ctxOf("me", "coach"), severity: "isolation" },
        `${Object.keys(h)[0]} does not change who the caller is`,
        "isolation",
      );
      want(
        await anon.get("/identity/me", { headers: h }),
        401,
        { ...ctxOf("me", "anon"), severity: "isolation" },
        `${Object.keys(h)[0]} alone is not a session`,
      );
    }
    await signOut(k.c);
    await k.c.dispose();
  });

  test("a sign-in from an untrusted site is refused", async () => {
    const anon = await client(null, "anon");
    const res = await anon.post(
      "/auth/sign-in/magic-link",
      { email: coach, callbackURL: "https://evil.example/" },
      { idempotencyKey: false, headers: { Origin: "https://evil.example" } },
    );
    want(
      res,
      "4xx",
      { ...ctxOf("auth", "anon"), severity: "isolation" },
      "magic link asked from evil.example",
    );
  });

  test("oversized and wrong-typed bodies are refused, never a 5xx", async () => {
    const anon = await client(null, "anon");
    const big = await anon.call("POST", "/auth/sign-in/email", {
      ...AUTH,
      rawBody: JSON.stringify({ email: coach, password: "x", pad: "y".repeat(2_000_000) }),
    });
    expectThat(
      big,
      big.status >= 400 && big.status < 500,
      ctxOf("auth", "anon"),
      `a 2 MB sign-in body is refused (got ${big.status})`,
      "5xx",
    );
    for (const raw of ["[]", "null", '"text"', "{", ""]) {
      const res = await anon.call("POST", "/auth/sign-in/email", { ...AUTH, rawBody: raw });
      expectThat(
        res,
        res.status >= 400 && res.status < 500,
        ctxOf("auth", "anon"),
        `body ${JSON.stringify(raw)} is a 4xx (got ${res.status})`,
        "5xx",
      );
    }
  });

  test("the local-only helpers say so in their answers", async () => {
    const anon = await client(null, "anon");
    // /dev/* must be `not_found` outside local; here we only check they never hand a session to
    // an address that has no account.
    const res = await anon.post("/dev/sign-in", {
      email: `e2e-${randomUUID().slice(0, 8)}@example.test`,
    });
    want(res, 404, ctxOf("devSignIn", "anon"), "dev sign-in for an unknown address");
  });
});
