import { randomUUID } from "node:crypto";

import { asRecord } from "../support/api-client";
import { expect, test } from "../support/fixtures";
import { PERSONAS, signInAs, type PersonaKey } from "../support/personas";
import { ACE } from "../support/env";
import { ALL_PERSONAS, expectThat, list, rec, str, want } from "./foundation";

/*
 * identity (services/platform/identity/accounts): who the caller is, switching academy, appearance, the public
 * pre-sign-in endpoints (lookup, password policy/reset, sign-up). Sessions are minted by the
 * harness; the public endpoints are rate limited, so each makes only a few calls with distinct
 * addresses.
 *
 * Not covered here (and why): account deletion (`POST /identity/me/deletion` ends the shared
 * persona session; only its 401 is asserted), sign-up success and email verification
 * (`POST /signup/account` -> mail link, no API to read the token back except the local outbox,
 * which would create real accounts), `/auth/*` (Better Auth's own surface), `/internal/*`.
 */
test.describe.configure({ mode: "serial" });

const svc = "identity";
const uniqueEmail = (topic: string): string =>
  `e2e-${topic}-${randomUUID().slice(0, 8)}@example.test`;

const CONSOLE_ROLE: Record<PersonaKey, string | null> = {
  owner: "owner",
  admin: "admin",
  branchManager: "branch_manager",
  finance: "finance",
  coach: "coach",
  frontDesk: "front_desk",
  medical: "medical",
  guardian: null,
  athlete: null,
};

test.describe("GET /identity/me", () => {
  for (const persona of ALL_PERSONAS) {
    test(`${persona}: profile, Elite membership, console role`, async ({ as }) => {
      const ctx = { service: svc, endpoint: "me", persona };
      const res = want(await (await as(persona)).get("/identity/me"), "2xx", ctx, "me");
      const me = rec(res.json);
      const user = rec(me.user);
      expectThat(
        res,
        str(user.email) === PERSONAS[persona],
        ctx,
        "user.email is the signed-in account",
      );
      expectThat(res, str(user.id).startsWith("usr_"), ctx, "user.id is a public usr_ id");
      expectThat(
        res,
        ["en", "ar", "ru"].includes(str(user.locale)),
        ctx,
        "user.locale is en|ar|ru",
      );
      const names = list(me.memberships).map((m) => str(rec(rec(m).tenant).name));
      expectThat(res, names.includes("Elite Sports Academy"), ctx, "memberships include Elite");
      expectThat(res, str(me.activeTenantId).startsWith("ten_"), ctx, "activeTenantId is set");
      expectThat(
        res,
        (me.consoleRole ?? null) === CONSOLE_ROLE[persona],
        ctx,
        `consoleRole is ${CONSOLE_ROLE[persona]} (got ${String(me.consoleRole)})`,
        "wrong-status",
      );
    });
  }

  test("anonymous and a bad bearer are 401", async ({ anon }) => {
    const ctx = { service: svc, endpoint: "me", persona: "anon" };
    want(await anon.get("/identity/me"), 401, ctx, "no credentials");
    want(
      await anon.get("/identity/me", { headers: { Authorization: "Bearer not-a-token" } }),
      401,
      ctx,
      "bad bearer",
    );
  });

  test("tenant B sees its own academy, not Elite's", async ({ as, tenantB }) => {
    const ctx = { service: svc, endpoint: "me", persona: "tenantB" };
    const a = rec((await (await as("owner")).get("/identity/me")).json);
    const res = want(await tenantB.get("/identity/me"), "2xx", ctx, "tenant B me");
    expectThat(
      res,
      str(rec(res.json).activeTenantId) !== str(a.activeTenantId),
      { ...ctx, severity: "isolation" },
      "the session decides the academy",
      "isolation",
    );
    expectThat(res, rec(res.json).personas !== undefined, ctx, "personas is present");
  });

  test("a client-sent tenant id header or query is ignored", async ({ as, tenantB }) => {
    const ctx = { service: svc, endpoint: "me", persona: "tenantB" };
    const elite = str(rec((await (await as("owner")).get("/identity/me")).json).activeTenantId);
    const before = str(rec((await tenantB.get("/identity/me")).json).activeTenantId);
    const res = want(
      await tenantB.get("/identity/me", {
        query: { tenantId: elite, tenant_id: elite },
        headers: { "X-Tenant-Id": elite, "X-Scope-Path": "elite" },
      }),
      "2xx",
      ctx,
      "me with spoofed tenant hints",
    );
    expectThat(
      res,
      str(rec(res.json).activeTenantId) === before,
      { ...ctx, severity: "isolation" },
      "spoofed tenant id changed the active academy",
      "isolation",
    );
  });
});

test.describe("POST /identity/switch-tenant", () => {
  test("switch to Ace and back on a private session; the snapshot and /me follow", async () => {
    const ctx = { service: svc, endpoint: "switchTenant", persona: "owner" };
    const s = await signInAs(PERSONAS.owner);
    try {
      const me = rec((await s.client.get("/identity/me")).json);
      const elite = str(me.activeTenantId);
      const aceTenant = list(me.memberships)
        .map((m) => rec(rec(m).tenant))
        .find((t) => str(t.name) === ACE);
      const ace = str(aceTenant?.id);
      expect(ace, "the owner is a member of Ace").toMatch(/^ten_/);

      const key = randomUUID();
      const first = want(
        await s.client.post("/identity/switch-tenant", { tenantId: ace }, { idempotencyKey: key }),
        "2xx",
        ctx,
        "switch to Ace",
      );
      expectThat(
        first,
        str(rec(rec(first.json).tenant).id) === ace,
        ctx,
        "the returned snapshot is Ace's",
      );
      const again = want(
        await s.client.post("/identity/switch-tenant", { tenantId: ace }, { idempotencyKey: key }),
        "2xx",
        ctx,
        "repeat with the same Idempotency-Key",
      );
      expect(again.json, "same key replays the same answer").toEqual(first.json);
      expect(str(rec((await s.client.get("/identity/me")).json).activeTenantId)).toBe(ace);

      want(
        await s.client.post("/identity/switch-tenant", { tenantId: elite }),
        "2xx",
        ctx,
        "switch back to Elite",
      );
      expect(str(rec((await s.client.get("/identity/me")).json).activeTenantId)).toBe(elite);
    } finally {
      await s.client.dispose();
    }
  });

  test("a tenant the caller is not a member of is not_found (no existence leak); a member switches", async ({
    as,
    tenantB,
  }) => {
    const ctx = { service: svc, endpoint: "switchTenant", persona: "guardian" };
    const aceId = str(rec((await tenantB.get("/identity/me")).json).activeTenantId);
    // demo-world.ts: Sara (guardian) and Daniel have an Ace membership; the admin does not.
    const outsider = want(
      await (await as("admin")).post("/identity/switch-tenant", { tenantId: aceId }),
      404,
      { ...ctx, persona: "admin", severity: "isolation" },
      "admin (not an Ace member) switching to Ace",
    );
    expect(outsider.code).toBe("not_found");
    const s = await signInAs(PERSONAS.guardian);
    try {
      const elite = str(rec((await s.client.get("/identity/me")).json).activeTenantId);
      want(
        await s.client.post("/identity/switch-tenant", { tenantId: aceId }),
        "2xx",
        ctx,
        "guardian with an Ace membership switches to Ace",
      );
      want(
        await s.client.post("/identity/switch-tenant", { tenantId: elite }),
        "2xx",
        ctx,
        "guardian switches back",
      );
    } finally {
      await s.client.dispose();
    }
    const g = await as("guardian");
    want(
      await g.post("/identity/switch-tenant", { tenantId: "ten_00000000000000000000000000" }),
      404,
      ctx,
      "unknown tenant",
    );
    want(await g.post("/identity/switch-tenant", { tenantId: "usr_x" }), 404, ctx, "wrong prefix");
  });

  test("validation: missing tenantId, wrong type, empty body, bad Idempotency-Key", async ({
    as,
  }) => {
    const ctx = { service: svc, endpoint: "switchTenant", persona: "athlete" };
    const c = await as("athlete");
    want(await c.post("/identity/switch-tenant", {}), "4xx", ctx, "missing tenantId");
    want(await c.post("/identity/switch-tenant", { tenantId: 42 }), "4xx", ctx, "numeric tenantId");
    want(
      await c.call("POST", "/identity/switch-tenant", { rawBody: "{not json" }),
      "4xx",
      ctx,
      "malformed JSON",
    );
    want(
      await c.post("/identity/switch-tenant", { tenantId: "ten_x" }, { idempotencyKey: false }),
      "4xx",
      ctx,
      "no Idempotency-Key",
    );
    want(
      await c.post("/identity/switch-tenant", { tenantId: "ten_x" }, { idempotencyKey: "x" }),
      "4xx",
      ctx,
      "too short Idempotency-Key",
    );
  });

  test("anonymous is 401", async ({ anon }) => {
    want(
      await anon.post("/identity/switch-tenant", { tenantId: "ten_x" }),
      401,
      { service: svc, endpoint: "switchTenant", persona: "anon" },
      "anonymous switch",
    );
  });
});

test.describe("appearance (/identity/me/appearance)", () => {
  test("partial update keeps unsent fields; reads back; other users unaffected", async ({
    as,
    cleanup,
  }) => {
    const ctx = { service: svc, endpoint: "saveMyAppearance", persona: "athlete" };
    const me = await as("athlete");
    const other = await as("coach");
    const otherBefore = rec((await other.get("/identity/me/appearance")).json).appearance;
    const before = rec((await me.get("/identity/me/appearance")).json).appearance;
    cleanup.add("restore athlete appearance", async () => {
      const b = rec(before);
      await me.patch("/identity/me/appearance", {
        mode: str(b.mode) || "system",
        preset: str(b.preset) || "academy",
        textSize: str(b.textSize) || "md",
      });
    });

    const set = want(
      await me.patch("/identity/me/appearance", { mode: "dark", textSize: "lg" }),
      "2xx",
      ctx,
      "set mode and textSize",
    );
    expect(rec(rec(set.json).appearance).mode).toBe("dark");
    expect(rec(rec(set.json).appearance).textSize).toBe("lg");

    const only = want(
      await me.patch("/identity/me/appearance", { mode: "light" }),
      "2xx",
      ctx,
      "set only mode",
    );
    const a = rec(rec(only.json).appearance);
    expectThat(only, a.mode === "light", ctx, "mode changed");
    expectThat(only, a.textSize === "lg", ctx, "textSize kept its stored value", "wrong-status");

    const read = rec(rec((await me.get("/identity/me/appearance")).json).appearance);
    expect(read.mode).toBe("light");
    expect(read.textSize).toBe("lg");
    expect(typeof read.updatedAt).toBe("string");

    const otherAfter = rec((await other.get("/identity/me/appearance")).json).appearance;
    expect(otherAfter, "another user's appearance is untouched").toEqual(otherBefore);
  });

  test("same Idempotency-Key twice replays the first result", async ({ as, cleanup }) => {
    const ctx = { service: svc, endpoint: "saveMyAppearance", persona: "athlete" };
    const me = await as("athlete");
    const before = rec((await me.get("/identity/me/appearance")).json).appearance;
    cleanup.add("restore", async () => {
      const b = rec(before);
      await me.patch("/identity/me/appearance", {
        mode: str(b.mode) || "system",
        textSize: str(b.textSize) || "md",
      });
    });
    const key = randomUUID();
    const one = want(
      await me.patch("/identity/me/appearance", { textSize: "xl" }, { idempotencyKey: key }),
      "2xx",
      ctx,
      "first",
    );
    const two = want(
      await me.patch("/identity/me/appearance", { textSize: "sm" }, { idempotencyKey: key }),
      "2xx",
      ctx,
      "replay",
    );
    expect(two.json, "replay returns the first answer").toEqual(one.json);
    expect(rec(rec((await me.get("/identity/me/appearance")).json).appearance).textSize).toBe("xl");
  });

  test("invalid mode, preset and textSize are 400, never stored", async ({ as }) => {
    const ctx = { service: svc, endpoint: "saveMyAppearance", persona: "athlete" };
    const me = await as("athlete");
    const before = (await me.get("/identity/me/appearance")).json;
    for (const body of [
      { mode: "sepia" },
      { mode: 1 },
      { mode: "" },
      { preset: "no-such-preset" },
      { textSize: "xxl" },
      { textSize: "LG" },
      { mode: "dark", textSize: "huge" },
    ])
      want(
        await me.patch("/identity/me/appearance", body),
        400,
        { ...ctx, request: { body } },
        `invalid ${JSON.stringify(body)}`,
      );
    want(
      await me.call("PATCH", "/identity/me/appearance", { rawBody: "[1,2" }),
      "4xx",
      ctx,
      "malformed JSON",
    );
    expect((await me.get("/identity/me/appearance")).json, "nothing was stored").toEqual(before);
  });

  test("anonymous is 401", async ({ anon }) => {
    const ctx = { service: svc, endpoint: "myAppearance", persona: "anon" };
    want(await anon.get("/identity/me/appearance"), 401, ctx, "read");
    want(await anon.patch("/identity/me/appearance", { mode: "dark" }), 401, ctx, "write");
  });
});

test.describe("public pre-sign-in endpoints", () => {
  test("lookup: same answer shape for a known and an unknown address (no enumeration)", async ({
    anon,
  }) => {
    const ctx = { service: svc, endpoint: "lookup", persona: "anon" };
    const known = want(
      await anon.post("/identity/lookup", { email: PERSONAS.owner }),
      "2xx",
      ctx,
      "known address",
    );
    const unknown = want(
      await anon.post("/identity/lookup", { email: uniqueEmail("lookup") }),
      "2xx",
      ctx,
      "unknown address",
    );
    expect(Object.keys(rec(known.json)).sort()).toEqual(Object.keys(rec(unknown.json)).sort());
    expectThat(
      known,
      list(rec(known.json).workspaces).length === 0,
      { ...ctx, severity: "isolation" },
      "the lookup must not list workspaces to an anonymous caller",
      "isolation",
    );
    expect(rec(known.json).audience).toBe(rec(unknown.json).audience);
  });

  test("lookup validation: missing, malformed, oversize, wrong type", async ({ anon }) => {
    const ctx = { service: svc, endpoint: "lookup", persona: "anon" };
    for (const body of [
      {},
      { email: "" },
      { email: "nope" },
      { email: "a@b" },
      { email: "x".repeat(300) + "@e.co" },
      { email: 5 },
    ])
      want(
        await anon.post("/identity/lookup", body),
        "4xx",
        { ...ctx, request: { body } },
        `lookup ${JSON.stringify(body).slice(0, 40)}`,
      );
    want(
      await anon.call("POST", "/identity/lookup", { rawBody: "{" }),
      "4xx",
      ctx,
      "malformed JSON",
    );
  });

  test("password policy: public, same shape with or without a token; oversize token is 400", async ({
    anon,
  }) => {
    const ctx = { service: svc, endpoint: "passwordPolicy", persona: "anon" };
    const plain = want(await anon.post("/identity/password/policy", {}), "2xx", ctx, "no token");
    const p = rec(plain.json);
    expectThat(
      plain,
      Number.isInteger(p.minLength) && Number(p.minLength) >= 8,
      ctx,
      "minLength >= 8",
    );
    expectThat(plain, Number(p.maxLength) >= Number(p.minLength), ctx, "maxLength >= minLength");
    expectThat(plain, typeof p.breachCheck === "boolean", ctx, "breachCheck is boolean");
    const junk = want(
      await anon.post("/identity/password/policy", { token: "junk-token" }),
      "2xx",
      ctx,
      "junk token",
    );
    expect(junk.json, "an invalid token gets the platform rule, same shape").toEqual(plain.json);
    want(
      await anon.post("/identity/password/policy", { token: "t".repeat(600) }),
      400,
      ctx,
      "oversize token",
    );
    want(await anon.post("/identity/password/policy", { token: 7 }), "4xx", ctx, "numeric token");
  });

  test("forgot password: invalid email 400; unknown address answers like any other", async ({
    anon,
  }) => {
    const ctx = { service: svc, endpoint: "forgotPassword", persona: "anon" };
    for (const body of [{}, { email: "" }, { email: "not-an-email" }])
      want(
        await anon.post("/identity/password/forgot", body),
        400,
        { ...ctx, request: { body } },
        "invalid email",
      );
    const r = want(
      await anon.post("/identity/password/forgot", { email: uniqueEmail("forgot") }),
      "2xx",
      ctx,
      "unknown address",
    );
    expect(r.text, "the answer must not reveal that the address is unknown").not.toMatch(
      /not found|no account|unknown|doesn't exist/i,
    );
  });

  test("reset password: bad token, short password and empty body are 400", async ({ anon }) => {
    const ctx = { service: svc, endpoint: "resetPassword", persona: "anon" };
    for (const body of [
      {},
      { token: "", newPassword: "Correct-horse-battery-9" },
      { token: "not-a-real-token", newPassword: "Correct-horse-battery-9" },
      { token: "not-a-real-token", newPassword: "short" },
      { token: "x".repeat(2000), newPassword: "y".repeat(500) },
    ])
      want(
        await anon.post("/identity/password/reset", body),
        400,
        { ...ctx, request: { body: "(redacted)" } },
        "bad reset",
      );
  });

  test("sign-up: validation before any account is made", async ({ anon }) => {
    const ctx = { service: svc, endpoint: "registerAccount", persona: "anon" };
    const ok = {
      email: uniqueEmail("signup"),
      password: null,
      firstName: "E2E",
      lastName: "Probe",
      locale: "en",
      callbackURL: "http://localhost:3000/verified",
    };
    for (const [what, body] of [
      ["bad email", { ...ok, email: "nope" }],
      ["no first name", { ...ok, firstName: " " }],
      ["no last name", { ...ok, lastName: "" }],
      ["61-char name", { ...ok, firstName: "x".repeat(61) }],
      ["numeric password", { ...ok, password: 12345678 }],
      ["foreign callbackURL", { ...ok, callbackURL: "https://evil.example/steal" }],
      ["javascript: callbackURL", { ...ok, callbackURL: "javascript:alert(1)" }],
    ] as const)
      want(
        await anon.post("/signup/account", body),
        400,
        { ...ctx, request: { body: "(redacted)" } },
        what,
      );
    const weak = want(
      await anon.post("/signup/account", { ...ok, password: "abc" }),
      400,
      { ...ctx, request: { body: "(redacted)" } },
      "password below the platform minimum",
    );
    expect(weak.text).not.toContain("abc");
  });

  test("sign-up status and resend: unknown claim is verified:false, unknown address looks the same", async ({
    anon,
  }) => {
    const ctx = { service: svc, endpoint: "signupStatus", persona: "anon" };
    for (const body of [{ claim: "junk" }, { claim: "a".repeat(64) }, {}]) {
      const r = await anon.post("/signup/status", body);
      want(r, [200, 400], { ...ctx, request: { body } }, "claim status");
      if (r.status === 200) expect(rec(r.json).verified).toBe(false);
    }
    const rctx = { service: svc, endpoint: "resendVerification", persona: "anon" };
    want(
      await anon.post("/signup/resend", { email: "nope", callbackURL: "http://localhost:3000/v" }),
      400,
      rctx,
      "resend: invalid email",
    );
    const r = want(
      await anon.post("/signup/resend", {
        email: uniqueEmail("resend"),
        callbackURL: "http://localhost:3000/v",
      }),
      "2xx",
      rctx,
      "resend: unknown address",
    );
    expect(rec(r.json).status).toBe("verification_sent");
  });

  test("account deletion and academy creation require a session", async ({ anon }) => {
    want(
      await anon.post("/identity/me/deletion", {}),
      401,
      { service: svc, endpoint: "requestDeletion", persona: "anon" },
      "anonymous deletion",
    );
    want(
      await anon.post("/signup/academy", {
        name: "E2E",
        sports: ["football"],
        country: "AE",
        language: "en",
        slug: "e2e-x",
      }),
      401,
      { service: svc, endpoint: "createAcademy", persona: "anon" },
      "anonymous academy creation",
    );
  });

  test("dev demo-accounts lists the seeded personas (local backend)", async ({ anon }) => {
    const r = await anon.get("/dev/demo-accounts");
    want(r, "2xx", { service: svc, endpoint: "demoAccounts", persona: "anon" }, "demo accounts");
    expect(asRecord(r.json), "response is an object").toBeTruthy();
    for (const email of Object.values(PERSONAS))
      expect(r.text, `${email} is a demo account`).toContain(email);
  });
});

// ---------------------------------------------------------------------------------------------
test.describe("second factor before money moments (row 20.7)", () => {
  test("a session without a second factor is refused a ledger export; the persona session passes", async ({
    as,
  }) => {
    const ctx = { service: "finance", endpoint: "exportLedgerJournal", persona: "owner" };
    // A plain sign-in (no factor) as the seeded owner, who has no passkey or authenticator.
    const plain = await signInAs(PERSONAS.owner, undefined, { secondFactor: false });
    try {
      const security = rec((await plain.client.get("/identity/me/security")).json);
      test.skip(
        Number(security.passkeys ?? 0) > 0 || security.totp === true,
        "the seeded owner has a second factor enrolled in this database",
      );
      const query = { from: "2026-01-01", to: "2026-01-31" };
      const refused = await plain.client.get("/finance/ledger/export", { query });
      want(refused, 403, ctx, "ledger export without a second factor");
      expect(refused.code, "permission_denied").toBe("permission_denied");
      expect(refused.message ?? "", "the stable enrolment message").toMatch(
        /^second factor required/,
      );
      // The same persona signed in with a factor (local dev sign-in) is let through.
      const owner = await as("owner");
      want(
        await owner.get("/finance/ledger/export", { query }),
        "2xx",
        ctx,
        "ledger export with a second factor",
      );
    } finally {
      await plain.client.dispose();
    }
  });
});
