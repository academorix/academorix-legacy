import { request } from "@playwright/test";
import { createHmac, randomUUID } from "node:crypto";

import { ApiClient, asRecord, type ApiResponse } from "../support/api-client";
import { unique } from "../support/create";
import { API_URL, isLocalApi } from "../support/env";
import { record, type Severity } from "../support/findings";
import { expect, test } from "../support/fixtures";
import { confirmBody } from "../../support/one-time-link";

/*
 * support: Support Access grants (the grantor's side), in-app help, tickets, the Intercom
 * identity and the operator endpoints (spec 046).
 *
 * Rules (services/platform/support/AGENTS.md, policy.ts): an account grant by any member; an academy grant
 * only by an Academy Owner (holds `owner`); hours are 1, 4, 24 or 72; the reason is 10-500
 * characters; the grantor or (academy grants) an owner revokes, a second revoke is a no-op 200;
 * a grantor's list holds their own account grants, and academy grants (all of them for owner and
 * admin, otherwise only their own). Operator endpoints answer not_found to everyone who is not on
 * the roster with a second factor, and no demo persona is.
 */
const SERVICE = "support";
const DENIED = [401, 403, 404];

// --- local helpers (shared helpers are owned by another agent) ----------------------------------
const arr = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.map(asRecord) : []);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const missingId = (prefix: string): string =>
  `${prefix}_0${Array.from({ length: 25 }, () => "0123456789abcdefghjkmnpqrstvwxyz"[Math.floor(Math.random() * 32)]).join("")}`;

/** services/platform/service-kit/support-access.ts OPERATOR_FACTOR_REQUIRED — the step-up refusal. */
const FACTOR_REQUIRED = "the operator console needs a second factor";
/** Better Auth's routes check the Origin (a trusted local console origin) and take no idempotency key. */
const AUTH = { idempotencyKey: false, headers: { Origin: "http://localhost:3000" } } as const;

/** RFC 6238 code (SHA-1, 6 digits, 30 s — Better Auth's defaults) for a base32 secret. */
function totp(base32: string, at = Date.now()): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const c of base32.replace(/=+$/, "").toUpperCase())
    bits += alphabet.indexOf(c).toString(2).padStart(5, "0");
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const h = createHmac("sha1", key).update(counter).digest();
  const o = h[h.length - 1]! & 0xf;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

function must(
  res: ApiResponse,
  persona: string,
  cond: boolean,
  summary: string,
  severity: Severity = "wrong-status",
  body?: unknown,
): void {
  if (!cond)
    record({
      severity: res.status >= 500 ? "5xx" : severity,
      check: "scenario",
      service: SERVICE,
      endpoint: `${res.method} ${res.path}`,
      method: res.method,
      path: res.path,
      persona,
      summary,
      request: { body },
      res,
    });
  expect(
    cond,
    `${summary} :: ${res.method} ${res.path} -> ${res.status} ${res.code ?? ""} ${res.message ?? ""}`,
  ).toBe(true);
}
const ok = (
  res: ApiResponse,
  persona: string,
  what: string,
  body?: unknown,
): Record<string, unknown> => {
  must(
    res,
    persona,
    res.status >= 200 && res.status < 300,
    `${what} should succeed`,
    "wrong-status",
    body,
  );
  return asRecord(res.json);
};
const refused = (
  res: ApiResponse,
  persona: string,
  what: string,
  statuses: number[] = DENIED,
): void =>
  must(res, persona, statuses.includes(res.status), `${what}: expected ${statuses.join("/")}`);
const invalid = (res: ApiResponse, persona: string, what: string, body?: unknown): void =>
  must(
    res,
    persona,
    res.status >= 400 && res.status < 500 && !!res.code,
    `${what}: expected a 4xx with an error code`,
    "wrong-status",
    body,
  );

const REASON = "e2e: checking a support access flow";
const grant = (over: Record<string, unknown> = {}) => ({
  scope: "account",
  hours: 1,
  reason: REASON,
  ...over,
});

// ------------------------------------------------------------------------------------------------
test.describe("support grants", () => {
  test("account grant lifecycle: create, idempotent retry, list, activity, revoke, revoke again", async ({
    as,
  }) => {
    const guardian = await as("guardian");
    const key = `e2e-grant-${Date.now()}`;
    const reason = `${REASON} ${key}`;
    const r = await guardian.post("/support/grants", grant({ reason, special: false }), {
      idempotencyKey: key,
    });
    const g = ok(r, "guardian", "create an account grant", grant({ reason }));
    const id = str(g.id);
    try {
      must(
        r,
        "guardian",
        id.length > 0 && g.scope === "account" && g.status === "active" && g.hours === 1,
        "an account grant is active for the hours asked",
      );
      must(
        r,
        "guardian",
        g.mine === true && g.canRevoke === true && g.special === false && g.reason === reason,
        "the grantor owns it, can revoke it, and sees their reason",
      );
      must(
        r,
        "guardian",
        Date.parse(str(g.expiresAt)) - Date.parse(str(g.createdAt)) === 3_600_000,
        "it expires exactly one hour after creation",
      );
      must(r, "guardian", asRecord(g.activity).sessions === 0, "no support session yet");

      const again = ok(
        await guardian.post("/support/grants", grant({ reason }), { idempotencyKey: key }),
        "guardian",
        "same key again",
      );
      must(r, "guardian", again.id === id, "same Idempotency-Key returns the same grant");
      const list = arr(asRecord((await guardian.get("/support/grants")).json).grants);
      must(
        r,
        "guardian",
        list.filter((x) => x.id === id).length === 1,
        "the grant is listed exactly once",
      );

      const act = ok(await guardian.get(`/support/grants/${id}/activity`), "guardian", "activity");
      must(
        r,
        "guardian",
        asRecord(act.grant).id === id &&
          arr(act.sessions).length === 0 &&
          arr(act.entries).length === 0,
        "a fresh grant has no sessions and no requests",
      );

      // Others cannot see, read or revoke someone's account grant.
      for (const p of ["owner", "admin", "finance", "coach", "frontDesk", "athlete"] as const) {
        const c = await as(p);
        const l = arr(asRecord((await c.get("/support/grants")).json).grants);
        must(
          r,
          p,
          !l.some((x) => x.id === id),
          `${p} does not list the guardian's account grant`,
          "isolation",
        );
        refused(await c.get(`/support/grants/${id}/activity`), p, `${p} reads its activity`, [404]);
        refused(await c.put(`/support/grants/${id}/revoke`), p, `${p} revokes it`, [404]);
      }

      const rev = ok(await guardian.put(`/support/grants/${id}/revoke`), "guardian", "revoke");
      must(
        r,
        "guardian",
        rev.status === "revoked" && typeof rev.endedAt === "string" && rev.canRevoke === false,
        "revoked: status, end time, nothing left to revoke",
      );
      const rev2 = ok(
        await guardian.put(`/support/grants/${id}/revoke`),
        "guardian",
        "revoke twice (a no-op)",
      );
      must(
        r,
        "guardian",
        rev2.status === "revoked" && rev2.endedAt === rev.endedAt,
        "a second revoke changes nothing",
      );
    } finally {
      await guardian.put(`/support/grants/${id}/revoke`);
    }
  });

  test("academy grants: only an Academy Owner creates; owner and admin see all, revoke is the owner's", async ({
    as,
  }) => {
    const owner = await as("owner");
    const admin = await as("admin");
    const fin = await as("finance");
    // Not owners: refused for the academy scope, still fine for their own account.
    for (const p of [
      "admin",
      "branchManager",
      "finance",
      "coach",
      "frontDesk",
      "medical",
      "guardian",
      "athlete",
    ] as const)
      refused(
        await (await as(p)).post("/support/grants", grant({ scope: "academy" })),
        p,
        `${p} creates an academy grant`,
        [403],
      );
    const r = await owner.post(
      "/support/grants",
      grant({ scope: "academy", hours: 4, special: true }),
    );
    const g = ok(r, "owner", "owner creates an academy grant");
    const id = str(g.id);
    try {
      must(
        r,
        "owner",
        g.scope === "academy" && g.hours === 4 && g.special === true && str(g.tenantId) !== "",
        "an academy grant carries the tenant, hours and the special allowance",
      );
      must(
        r,
        "owner",
        asRecord(g.impersonated).userId === asRecord(g.grantor).userId,
        "by default support acts as the owner themself",
      );
      must(
        r,
        "owner",
        arr(asRecord((await owner.get("/support/grants")).json).grants).some((x) => x.id === id),
        "the owner lists it",
      );
      must(
        r,
        "admin",
        arr(asRecord((await admin.get("/support/grants")).json).grants).some(
          (x) => x.id === id && x.mine === false,
        ),
        "an admin sees the academy's grants, not as theirs",
      );
      must(
        r,
        "finance",
        !arr(asRecord((await fin.get("/support/grants")).json).grants).some((x) => x.id === id),
        "a finance user does not see the academy's grants",
        "isolation",
      );
      refused(
        await fin.get(`/support/grants/${id}/activity`),
        "finance",
        "finance reads academy grant activity",
        [404],
      );
      refused(await fin.put(`/support/grants/${id}/revoke`), "finance", "finance revokes", [404]);
      // An admin sees it but is not an owner and not the grantor.
      refused(
        await admin.put(`/support/grants/${id}/revoke`),
        "admin",
        "an admin revokes an owner's academy grant",
        [403],
      );
      must(
        r,
        "owner",
        ok(await owner.get(`/support/grants/${id}/activity`), "owner", "owner reads activity")
          .grant !== undefined,
        "the owner reads the activity",
      );
      // Support acting as someone who is not in the academy is refused.
      invalid(
        await owner.post(
          "/support/grants",
          grant({ scope: "academy", impersonatedUserId: missingId("usr") }),
        ),
        "owner",
        "impersonate a non-member",
      );
      invalid(
        await owner.post(
          "/support/grants",
          grant({ scope: "academy", impersonatedUserId: "not-a-user" }),
        ),
        "owner",
        "impersonate a malformed user id",
      );
      const rev = ok(await owner.put(`/support/grants/${id}/revoke`), "owner", "owner revokes");
      must(r, "owner", rev.status === "revoked", "revoked");
    } finally {
      await owner.put(`/support/grants/${id}/revoke`);
    }
  });

  test("validation: hours, reason, scope and ids", async ({ as }) => {
    const c = await as("owner");
    const bad: [string, Record<string, unknown>][] = [
      ["2 hours", { hours: 2 }],
      ["0 hours", { hours: 0 }],
      // 1, 4, 24, 72 or 168 (7 days, owner decision P-11); nothing in between or beyond.
      ["48 hours", { hours: 48 }],
      ["336 hours", { hours: 336 }],
      ["fractional hours", { hours: 1.5 }],
      ["hours as a string", { hours: "4" }],
      ["a 9-character reason", { reason: "too short" }],
      ["a blank reason", { reason: "          " }],
      ["a 501-character reason", { reason: "r".repeat(501) }],
      ["unknown scope", { scope: "tenant" }],
      ["missing scope", { scope: undefined }],
      ["special as a string", { special: "yes" }],
    ];
    for (const [name, patch] of bad) {
      const body = grant(patch);
      invalid(await c.post("/support/grants", body), "owner", name, body);
    }
    for (const reason of ["r".repeat(10), "r".repeat(500)]) {
      const g = ok(
        await c.post("/support/grants", grant({ reason })),
        "owner",
        `a ${reason.length}-character reason`,
      );
      await c.put(`/support/grants/${str(g.id)}/revoke`);
    }
    for (const h of [1, 4, 24, 72, 168]) {
      const g = ok(await c.post("/support/grants", grant({ hours: h })), "owner", `${h} hours`);
      must(await c.get("/support/grants"), "owner", g.hours === h, `${h} hours is stored`);
      await c.put(`/support/grants/${str(g.id)}/revoke`);
    }
    invalid(
      await c.post("/support/grants", grant(), { idempotencyKey: false }),
      "owner",
      "no Idempotency-Key",
    );
    invalid(await c.call("POST", "/support/grants", { rawBody: "[" }), "owner", "malformed JSON");
    for (const bad2 of ["not-an-id", missingId("sag")]) {
      const status = bad2 === "not-an-id" ? [400, 404] : [404];
      refused(await c.put(`/support/grants/${bad2}/revoke`), "owner", `revoke ${bad2}`, status);
      refused(
        await c.get(`/support/grants/${bad2}/activity`),
        "owner",
        `activity of ${bad2}`,
        status,
      );
    }
    refused(
      await c.put("/support/sessions/not-an-id/exit"),
      "owner",
      "exit a malformed session id",
      [400, 404],
    );
    refused(
      await c.put(`/support/sessions/${missingId("ims")}/exit`),
      "owner",
      "exit an unknown session",
      [404],
    );
  });

  test("tenant B cannot see, read or revoke tenant A's academy grants", async ({ as, tenantB }) => {
    const owner = await as("owner");
    const g = ok(
      await owner.post("/support/grants", grant({ scope: "academy" })),
      "owner",
      "A grants academy access",
    );
    const id = str(g.id);
    try {
      const l = await tenantB.get("/support/grants");
      must(
        l,
        "tenantB",
        l.status === 200 && !l.text.includes(id),
        "A's academy grant is not in B's list",
        "isolation",
      );
      refused(
        await tenantB.get(`/support/grants/${id}/activity`),
        "tenantB",
        "B reads A's grant activity",
        [404],
      );
      refused(
        await tenantB.put(`/support/grants/${id}/revoke`),
        "tenantB",
        "B revokes A's grant",
        [404],
      );
      const still = ok(
        await owner.get(`/support/grants/${id}/activity`),
        "owner",
        "A still reads its grant",
      );
      expect(asRecord(still.grant).status, "B's revoke attempt changed nothing").toBe("active");
      // A tenant id in the body is not honoured: B's academy grant lands in B.
      const bg = ok(
        await tenantB.post(
          "/support/grants",
          { ...grant({ scope: "academy" }), tenantId: str(g.tenantId) },
          { headers: { "X-Tenant-Id": str(g.tenantId) } },
        ),
        "tenantB",
        "B grants its own academy",
      );
      try {
        must(
          l,
          "tenantB",
          bg.tenantId !== g.tenantId,
          "a client-sent tenant id did not move the grant into A",
          "isolation",
        );
        must(
          l,
          "owner",
          !arr(asRecord((await owner.get("/support/grants")).json).grants).some(
            (x) => x.id === bg.id,
          ),
          "B's grant is not in A's list",
          "isolation",
        );
      } finally {
        await tenantB.put(`/support/grants/${str(bg.id)}/revoke`);
      }
    } finally {
      await owner.put(`/support/grants/${id}/revoke`);
    }
  });
});

// ------------------------------------------------------------------------------------------------
test.describe("support session, operator and chat identity", () => {
  test("nobody in the demo world is an operator: /support/session says so and operator endpoints hide", async ({
    as,
    anon,
  }) => {
    for (const p of [
      "owner",
      "admin",
      "branchManager",
      "finance",
      "coach",
      "frontDesk",
      "medical",
      "guardian",
      "athlete",
    ] as const) {
      const c = await as(p);
      const s = await c.get("/support/session");
      const body = ok(s, p, `${p} reads the support session`);
      must(
        s,
        p,
        body.operator === false &&
          body.operatorFactor === false &&
          body.actingFor === null &&
          Array.isArray(body.capabilities) &&
          (body.capabilities as unknown[]).length === 0,
        `${p} is not an operator and is not being impersonated`,
      );
      refused(
        await c.get("/support/operator/tenants"),
        p,
        `${p} lists tenants as an operator`,
        [404],
      );
      refused(
        await c.get("/support/operator/grants"),
        p,
        `${p} lists open grants as an operator`,
        [404],
      );
      refused(
        await c.post(`/support/grants/${missingId("sag")}/enter`),
        p,
        `${p} enters a grant`,
        [404],
      );
    }
    for (const path of [
      "/support/session",
      "/support/grants",
      "/support/help",
      "/support/intercom/identity",
      "/support/chat/identity",
      "/support/operator/tenants",
      "/support/operator/grants",
    ])
      refused(await anon.get(path), "anonymous", `GET ${path} without credentials`, [401]);
    refused(
      await anon.post("/support/tickets", {}),
      "anonymous",
      "ticket without credentials",
      [401],
    );
    refused(
      await anon.post("/support/grants", grant()),
      "anonymous",
      "grant without credentials",
      [401],
    );
  });

  test("a rostered operator needs a second factor: password only is refused, TOTP and a backup code open the console", async () => {
    test.skip(!isLocalApi, "needs the local-only POST /dev/support/roster and /dev/signup-outbox");
    test.setTimeout(120_000);
    const ctx = await request.newContext({ baseURL: API_URL });
    const raw = new ApiClient(ctx, "operator", null);
    const email = `${unique("operator")}@example.com`;
    const password = `Op-${randomUUID()}`;

    // An account with a password, verified through the local dev outbox.
    ok(
      await raw.post("/signup/account", {
        email,
        password,
        firstName: "Olga",
        lastName: "Operator",
        locale: "en",
        callbackURL: "http://localhost:3000/verified",
      }),
      "operator",
      "sign up the operator account",
    );
    const link = str(
      asRecord(asRecord((await raw.get("/dev/signup-outbox", { query: { email } })).json).entry)
        .url,
    );
    expect(link, "verification link in the dev outbox").not.toBe("");
    const verifyUrl = new URL(link);
    // Its own cookie jar: verification signs the user in, and any request carrying that session
    // would run the authHandler and cache "not an operator" before the roster change below.
    const verifier = await request.newContext({ baseURL: API_URL });
    // ACA-2199: a GET of the link only shows its page; the confirm POST (as the app sends it) verifies.
    await verifier.post("/auth/links/confirm", {
      data: confirmBody(verifyUrl.toString()),
      maxRedirects: 0,
    });
    await verifier.dispose();

    // Rostered before its first authenticated call (identity caches the Operator Flag a minute).
    const userId = str(asRecord((await raw.post("/dev/sign-in", { email })).json).userId);
    ok(await raw.post("/dev/support/roster", { userId }), "operator", "put the user on the roster");

    const signIn = async (): Promise<ApiResponse> =>
      raw.post("/auth/sign-in/email", { email, password }, AUTH);
    const tokenOf = (r: ApiResponse): string =>
      r.headers["set-auth-token"] ?? str(asRecord(r.json).token);

    // Password only: the operator flag is there, the second factor is not — every operator
    // action refuses with the stable step-up message (criterion 5.3).
    const first = await signIn();
    ok(first, "operator", "password sign-in");
    const pw = new ApiClient(ctx, "operator (password)", tokenOf(first));
    const sessionRes = await pw.get("/support/session");
    const s = ok(sessionRes, "operator", "read the support session");
    must(
      sessionRes,
      "operator",
      s.operator === true && s.operatorFactor === false,
      "password-only operator: operator=true, operatorFactor=false",
    );
    for (const path of ["/support/operator/tenants", "/support/operator/grants"]) {
      const r = await pw.get(path);
      must(
        r,
        "operator",
        r.status === 403 && r.message === FACTOR_REQUIRED,
        `${path} without a second factor answers the step-up refusal`,
      );
    }
    const enter = await pw.post(`/support/grants/${missingId("sag")}/enter`);
    must(
      enter,
      "operator",
      enter.status === 403 || enter.status === 404,
      "enter without a second factor is refused",
    );

    // Enrol TOTP (enable + first code), keep the backup codes.
    const enable = ok(
      await pw.post("/auth/two-factor/enable", { password }, AUTH),
      "operator",
      "enable two-factor",
    );
    const secret = new URL(str(enable.totpURI)).searchParams.get("secret") ?? "";
    const backupCodes = Array.isArray(enable.backupCodes) ? enable.backupCodes.map(str) : [];
    expect(secret, "TOTP secret").not.toBe("");
    expect(backupCodes.length, "backup codes issued").toBeGreaterThan(0);
    ok(
      await pw.post("/auth/two-factor/verify-totp", { code: totp(secret) }, AUTH),
      "operator",
      "confirm the TOTP enrolment",
    );

    // Each factor: password → challenge → factor → a session that opens the operator console.
    for (const [factor, path, code] of [
      ["totp", "/auth/two-factor/verify-totp", () => totp(secret)],
      ["backup code", "/auth/two-factor/verify-backup-code", () => backupCodes[0]!],
    ] as const) {
      const challenge = await signIn();
      must(
        challenge,
        "operator",
        asRecord(challenge.json).twoFactorRedirect === true,
        "a password sign-in now asks for the second factor",
      );
      const done = await raw.post(path, { code: code() }, AUTH);
      ok(done, "operator", `finish sign-in with a ${factor}`);
      const op = new ApiClient(ctx, `operator (${factor})`, tokenOf(done));
      const opSession = await op.get("/support/session");
      const session = ok(opSession, "operator", "read the support session");
      must(
        opSession,
        "operator",
        session.operator === true && session.operatorFactor === true,
        `${factor}: operator=true, operatorFactor=true`,
      );
      ok(await op.get("/support/operator/tenants"), "operator", `${factor}: list academies`);
      ok(await op.get("/support/operator/grants"), "operator", `${factor}: list open grants`);
    }
    await ctx.dispose();
  });

  test("help articles for a route; unknown routes and locales are safe", async ({ as }) => {
    const c = await as("coach");
    const r = await c.get("/support/help", { query: { route: "/athletes", locale: "en" } });
    const h = ok(r, "coach", "help for /athletes");
    must(
      r,
      "coach",
      h.route === "/athletes" &&
        Array.isArray(h.articles) &&
        typeof h.helpCentreUrl === "string" &&
        typeof h.searchUrl === "string",
      "help carries the route, articles and the Help Centre links",
    );
    // ACA-2124: help.academorix.com serves the console; no help link may lead there, and with no
    // Help Centre address (the default) there is no link and no article list at all.
    must(
      r,
      "coach",
      !JSON.stringify(h).includes("help.academorix.com") &&
        (str(h.helpCentreUrl) !== "" || arr(h.articles).length === 0),
      "no help link leads to help.academorix.com",
    );
    must(
      r,
      "coach",
      arr(h.articles).every((a) => str(a.title) !== "" && str(a.url).startsWith("http")),
      "every article has a title and a URL",
      "schema-gap",
    );
    const ar = ok(
      await c.get("/support/help", { query: { route: "/athletes", locale: "ar" } }),
      "coach",
      "Arabic help",
    );
    must(
      r,
      "coach",
      str(ar.helpCentreUrl) === "" || str(ar.helpCentreUrl).includes("/ar"),
      "the Arabic locale points at the Arabic Help Centre",
    );
    for (const locale of ["ru", "xx", ""])
      ok(
        await c.get("/support/help", { query: { route: "/", locale } }),
        "coach",
        `locale "${locale}"`,
      );
    const long = ok(
      await c.get("/support/help", { query: { route: `/${"r".repeat(2000)}` } }),
      "coach",
      "a very long route",
    );
    must(r, "coach", str(long.route).length <= 512, "the route is cut to 512 characters");
    ok(await c.get("/support/help"), "coach", "no route at all");
    for (const p of ["owner", "guardian", "athlete", "medical"] as const)
      ok(await (await as(p)).get("/support/help", { query: { route: "/" } }), p, `${p} reads help`);
  });

  test("tickets: create, idempotency, validation, any member may contact support", async ({
    as,
  }) => {
    const guardian = await as("guardian");
    const secret = `sentinel-support-${Date.now().toString(16)}-never-printed`;
    const ticket = (over: Record<string, unknown> = {}) => ({
      surface: "console",
      route: "/billing?tab=x",
      category: "question",
      message: `${secret} I cannot find my invoice.`,
      appVersion: "e2e",
      locale: "en",
      ...over,
    });
    const key = `e2e-ticket-${Date.now()}`;
    const r = await guardian.post("/support/tickets", ticket(), { idempotencyKey: key });
    const t = ok(r, "guardian", "file a ticket");
    must(
      r,
      "guardian",
      str(t.id) !== "" && t.status === "open" && !Number.isNaN(Date.parse(str(t.createdAt))),
      "a ticket is open with an id and a time",
    );
    const again = ok(
      await guardian.post("/support/tickets", ticket(), { idempotencyKey: key }),
      "guardian",
      "same key again",
    );
    must(r, "guardian", again.id === t.id, "same Idempotency-Key returns the same ticket");
    const other = ok(
      await guardian.post("/support/tickets", ticket()),
      "guardian",
      "a new key files a new ticket",
    );
    must(r, "guardian", other.id !== t.id, "a different key is a different ticket");
    for (const category of [
      "question",
      "problem",
      "billing",
      "account",
      "feature_request",
      "other",
    ])
      ok(
        await guardian.post("/support/tickets", ticket({ category })),
        "guardian",
        `category ${category}`,
      );
    for (const surface of ["console", "mobile"])
      ok(
        await guardian.post("/support/tickets", ticket({ surface })),
        "guardian",
        `surface ${surface}`,
      );

    const bad: [string, Record<string, unknown>][] = [
      ["unknown surface", { surface: "desktop" }],
      ["unknown category", { category: "rant" }],
      ["a 9-character message", { message: "too short" }],
      ["a 5001-character message", { message: "m".repeat(5001) }],
      ["a screenshot that is not a file id", { screenshotRef: "https://evil.example/shot.png" }],
      ["a screenshot id of the wrong kind", { screenshotRef: missingId("ath") }],
      ["route missing", { route: undefined }],
      ["appVersion missing", { appVersion: undefined }],
      ["locale missing", { locale: undefined }],
    ];
    for (const [name, patch] of bad) {
      const body = ticket(patch);
      invalid(await guardian.post("/support/tickets", body), "guardian", name, body);
    }
    ok(
      await guardian.post("/support/tickets", ticket({ message: "m".repeat(5000) })),
      "guardian",
      "a 5000-character message",
    );
    ok(
      await guardian.post("/support/tickets", ticket({ screenshotRef: missingId("fil") })),
      "guardian",
      "a well-formed screenshot reference",
    );
    ok(
      await guardian.post(
        "/support/tickets",
        ticket({ appVersion: "v".repeat(300), locale: "l".repeat(100) }),
      ),
      "guardian",
      "long appVersion and locale are cut, not refused",
    );
    invalid(
      await guardian.post("/support/tickets", ticket(), { idempotencyKey: false }),
      "guardian",
      "no Idempotency-Key",
    );
    invalid(
      await guardian.call("POST", "/support/tickets", { rawBody: "nope" }),
      "guardian",
      "malformed JSON",
    );
    for (const p of [
      "owner",
      "admin",
      "branchManager",
      "finance",
      "coach",
      "frontDesk",
      "medical",
      "athlete",
    ] as const)
      ok(await (await as(p)).post("/support/tickets", ticket()), p, `${p} files a ticket`);
    // Ticket text is free text and personal: it is never echoed by a read endpoint or the audit log.
    const owner = await as("owner");
    const audit = await owner.get("/audit/log", { query: { limit: 100 } });
    must(
      audit,
      "owner",
      audit.status < 500 && !audit.text.includes(secret),
      "a ticket message never reaches the audit log",
      "isolation",
    );
    const grants = await guardian.get("/support/grants");
    must(
      grants,
      "guardian",
      !grants.text.includes(secret),
      "tickets are not echoed by the grants list",
      "isolation",
    );
  });

  test("intercom identity exposes only the allow-listed attributes, only to staff", async ({
    as,
  }) => {
    const ALLOWED = ["user_id", "role", "academy_id", "academy_name", "plan", "locale"];
    for (const p of [
      "owner",
      "admin",
      "branchManager",
      "finance",
      "coach",
      "frontDesk",
      "medical",
    ] as const) {
      const r = await (await as(p)).get("/support/intercom/identity", { query: { locale: "en" } });
      const i = ok(r, p, `${p} reads the chat identity`);
      must(
        r,
        p,
        typeof i.enabled === "boolean" && ["us", "eu", "au"].includes(str(i.region)),
        "identity has `enabled` and a region",
        "schema-gap",
      );
      if (i.enabled === true) {
        must(
          r,
          p,
          Object.keys(asRecord(i.attributes)).sort().join() === [...ALLOWED].sort().join(),
          "attributes are exactly the allow-list",
          "isolation",
        );
        must(
          r,
          p,
          str(i.intercomUserJwt).split(".").length === 3 && str(i.appId) !== "",
          "an enabled identity has a signed JWT and an app id",
        );
      } else {
        must(
          r,
          p,
          i.attributes === null && i.intercomUserJwt === null && str(i.reason) !== "",
          "a disabled identity carries a reason and nothing else",
        );
      }
    }
    for (const p of ["guardian", "athlete"] as const) {
      const r = await (await as(p)).get("/support/intercom/identity");
      const i = ok(r, p, `${p} reads the chat identity`);
      must(
        r,
        p,
        i.enabled === false &&
          // A guardian may chat only with the mobile flag on and their own consent (ACA-78);
          // the seed has neither, so chat stays off. An athlete is never in the audience.
          (p === "guardian"
            ? i.reason === "disabled" || i.reason === "no_consent"
            : i.reason === "not_staff") &&
          i.attributes === null &&
          i.intercomUserJwt === null,
        `${p} is not staff: chat is off with no attributes`,
        "isolation",
      );
    }
    const ar = ok(
      await (await as("owner")).get("/support/intercom/identity", { query: { locale: "fr" } }),
      "owner",
      "unknown locale",
    );
    if (ar.enabled === true)
      expect(asRecord(ar.attributes).locale, "unknown locales fall back to en").toBe("en");
  });

  test("support chat identity names the provider; Chatwoot gets only the allow-list", async ({
    as,
  }) => {
    const ALLOWED = ["role", "academy_id", "academy_name", "plan", "locale"];
    for (const p of ["owner", "coach", "frontDesk", "medical", "guardian", "athlete"] as const) {
      const r = await (await as(p)).get("/support/chat/identity", { query: { locale: "en" } });
      const i = ok(r, p, `${p} reads the support chat identity`);
      must(
        r,
        p,
        ["none", "intercom", "chatwoot"].includes(str(i.provider)) &&
          typeof i.enabled === "boolean",
        "identity names a provider and has `enabled`",
        "schema-gap",
      );
      if (i.enabled === true) {
        const c = asRecord(i.chatwoot);
        must(
          r,
          p,
          i.provider === "chatwoot" &&
            Object.keys(asRecord(c.attributes)).sort().join() === [...ALLOWED].sort().join() &&
            /^[0-9a-f]{64}$/.test(str(c.identifierHash)) &&
            str(c.baseUrl).startsWith("https://"),
          "an enabled Chatwoot identity is signed and carries exactly the allow-list",
          "isolation",
        );
      } else {
        must(
          r,
          p,
          i.chatwoot === null && str(i.reason) !== "",
          "a disabled identity carries a reason and nothing else",
        );
      }
      if (p === "athlete" && i.provider === "chatwoot")
        must(r, p, i.enabled === false, "an athlete is never in the chat audience", "isolation");
    }
  });
});
