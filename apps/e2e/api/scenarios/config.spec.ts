import { randomUUID } from "node:crypto";

import type { ApiResponse } from "../support/api-client";
import { expect, test } from "../support/fixtures";
import { ALL_PERSONAS, expectThat, list, rec, str, want } from "./_foundation";

/*
 * config (services/platform/config): `GET /config/bootstrap` (public, pre-sign-in) and `GET /me/config`
 * (the signed-in member's config). Both are raw endpoints that answer ETag / 304 and must never
 * carry a secret. The bootstrap endpoint allows 120 requests a minute per address (hinted ones
 * 60), so this file keeps its calls to a few dozen.
 *
 * Not covered: the platform status / release-policy writes (`/internal/config/*`, operator
 * only), the 429 limits themselves (burning the shared address budget would break other specs).
 */
test.describe.configure({ mode: "serial" });

const svc = "config";
const BOOT = "/config/bootstrap";
const ok = { platform: "web", version: "1.0.0" };
const SECRET_LOOKING =
  /sk_(live|test)_|whsec_|rk_(live|test)_|Bearer\s+[A-Za-z0-9._-]{20,}|-----BEGIN/;
const BRANDING_FIELDS = ["id", "slug", "name", "logo", "theme", "poweredBy"];

const header = (r: ApiResponse, name: string): string | undefined => r.headers[name.toLowerCase()];

test.describe("GET /config/bootstrap (public)", () => {
  test("every platform gets a config with ETag and a public cache policy", async ({ anon }) => {
    const ctx = { service: svc, endpoint: "bootstrap", persona: "anon" };
    for (const platform of ["ios", "android", "web"]) {
      const r = want(
        await anon.get(BOOT, { query: { platform, version: "1.4.0" } }),
        200,
        ctx,
        `platform ${platform}`,
      );
      const b = rec(r.json);
      expectThat(r, typeof b.generatedAt === "string", ctx, "generatedAt");
      expectThat(
        r,
        rec(b.release).platform === undefined || rec(b.release).platform === platform,
        ctx,
        "release is for the requesting platform",
      );
      expectThat(
        r,
        Array.isArray(b.releases) && list(b.releases).length >= 1,
        ctx,
        "releases for every platform",
      );
      expectThat(
        r,
        typeof rec(b.updateDecision) === "object" && b.updateDecision !== undefined,
        ctx,
        "updateDecision",
      );
      expectThat(
        r,
        Array.isArray(rec(b.locales).codes) && typeof rec(b.locales).default === "string",
        ctx,
        "locales",
      );
      expectThat(r, b.academy === null, ctx, "no hint -> academy is null");
      expectThat(r, b.status !== undefined && b.flags !== undefined, ctx, "status and flags");
      expectThat(
        r,
        /^"[0-9a-f]{32}"$/.test(header(r, "etag") ?? ""),
        ctx,
        `strong ETag (got ${header(r, "etag")})`,
      );
      expectThat(
        r,
        /public/.test(header(r, "cache-control") ?? "") &&
          /max-age=60/.test(header(r, "cache-control") ?? ""),
        ctx,
        `public, max-age=60 (got ${header(r, "cache-control")})`,
      );
      expectThat(
        r,
        !SECRET_LOOKING.test(r.text),
        { ...ctx, severity: "isolation" },
        "no secret-looking value in the bootstrap body",
        "isolation",
      );
    }
  });

  test("If-None-Match: the current ETag is 304 with an empty body; a stale one is 200", async ({
    anon,
  }) => {
    const ctx = { service: svc, endpoint: "bootstrap", persona: "anon" };
    const first = want(await anon.get(BOOT, { query: ok }), 200, ctx, "first");
    const etag = header(first, "etag") ?? "";
    expect(etag).toBeTruthy();
    const cached = want(
      await anon.get(BOOT, { query: ok, headers: { "If-None-Match": etag } }),
      304,
      ctx,
      "current ETag",
    );
    expect(cached.text, "304 has no body").toBe("");
    expect(header(cached, "etag")).toBe(etag);
    want(
      await anon.get(BOOT, { query: ok, headers: { "If-None-Match": `W/${etag}` } }),
      304,
      ctx,
      "weak comparison",
    );
    want(
      await anon.get(BOOT, { query: ok, headers: { "If-None-Match": '"stale", "other"' } }),
      200,
      ctx,
      "stale list",
    );
    want(
      await anon.get(BOOT, { query: ok, headers: { "If-None-Match": "*" } }),
      304,
      ctx,
      "wildcard",
    );
    const again = want(
      await anon.get(BOOT, { query: ok }),
      200,
      ctx,
      "unchanged config keeps its tag",
    );
    expect(header(again, "etag"), "same content, same ETag (generatedAt is excluded)").toBe(etag);
  });

  test("validation: platform and version", async ({ anon }) => {
    const ctx = { service: svc, endpoint: "bootstrap", persona: "anon" };
    for (const query of [
      {},
      { platform: "web" },
      { version: "1.0.0" },
      { platform: "windows", version: "1.0.0" },
      { platform: "WEB", version: "1.0.0" },
      { platform: "web", version: "abc" },
      { platform: "web", version: "" },
      { platform: "web", version: `1.0.0${"x".repeat(300)}` },
      { platform: "web'; drop table", version: "1.0.0" },
    ]) {
      const r = want(
        await anon.get(BOOT, { query }),
        400,
        { ...ctx, request: { query } },
        `query ${JSON.stringify(query).slice(0, 50)}`,
      );
      expect(r.code, "error body is {code,message}").toBe("invalid_argument");
    }
    want(
      await anon.get(BOOT, { query: { ...ok, version: "1.2.3-beta.1+build" } }),
      200,
      ctx,
      "pre-release version string",
    );
    want(await anon.get(BOOT, { query: { ...ok, version: "45" } }), 200, ctx, "a build number");
    want(await anon.post(BOOT, {}), [404, 405], ctx, "POST is not served");
  });

  test("branding hint: a known workspace shows only the public field set; unknown ones look the same as no hint", async ({
    anon,
    as,
  }) => {
    const ctx = { service: svc, endpoint: "bootstrap", persona: "anon" };
    const me = rec((await (await as("owner")).get("/identity/me")).json);
    const elite = rec(
      list(me.memberships)
        .map((m) => rec(rec(m).tenant))
        .find((t) => t.name === "Elite Sports Academy"),
    );
    const hinted = want(
      await anon.get(BOOT, { query: { ...ok, workspace: str(elite.slug) } }),
      200,
      ctx,
      "known workspace",
    );
    const academy = rec(rec(hinted.json).academy);
    expectThat(
      hinted,
      academy.slug === elite.slug && academy.name === elite.name,
      ctx,
      "branding of the named academy",
    );
    expectThat(hinted, academy.poweredBy === true, ctx, "poweredBy");
    const extra = Object.keys(academy).filter((k) => !BRANDING_FIELDS.includes(k));
    expectThat(
      hinted,
      extra.length === 0,
      { ...ctx, severity: "isolation" },
      `only the public field set leaves (extra: ${extra.join(",")})`,
      "isolation",
    );
    expectThat(
      hinted,
      !/tenantId|accountId|plan|email|owner/i.test(JSON.stringify(academy)),
      { ...ctx, severity: "isolation" },
      "no tenant internals in the hint",
      "isolation",
    );

    const none = rec(want(await anon.get(BOOT, { query: ok }), 200, ctx, "no hint").json);
    for (const workspace of [
      `e2e-${randomUUID().slice(0, 8)}`,
      "UPPER space!",
      "x".repeat(80),
      "-bad-",
    ]) {
      const r = want(
        await anon.get(BOOT, { query: { ...ok, workspace } }),
        200,
        { ...ctx, request: { query: { workspace } } },
        `workspace '${workspace.slice(0, 12)}'`,
      );
      expect(rec(r.json).academy, "unknown / malformed -> academy null, same 200").toBeNull();
      expect(Object.keys(rec(r.json)).sort(), "same shape as no hint").toEqual(
        Object.keys(none).sort(),
      );
    }
    for (const invite of [
      "junk",
      "ten_00000000000000000000000000.AAAAAAAAAAAAAAAAAAAAAAAA",
      `ten_${"a".repeat(26)}.${"b".repeat(32)}`,
    ]) {
      const r = want(await anon.get(BOOT, { query: { ...ok, invite } }), 200, ctx, "invite hint");
      expectThat(
        r,
        rec(r.json).academy === null,
        { ...ctx, severity: "isolation" },
        "an unknown or malformed invite leaks nothing",
        "isolation",
      );
    }
  });
});

test.describe("GET /me/config (signed in)", () => {
  const ME = "/me/config";

  test("anonymous and a bad bearer are 401", async ({ anon }) => {
    const ctx = { service: svc, endpoint: "myConfig", persona: "anon" };
    want(await anon.get(ME), 401, ctx, "no credentials");
    want(
      await anon.get(ME, { headers: { Authorization: "Bearer not-a-token" } }),
      401,
      ctx,
      "bad bearer",
    );
  });

  for (const persona of ALL_PERSONAS) {
    test(`${persona}: the active academy's config, private and uncached`, async ({ as }) => {
      const ctx = { service: svc, endpoint: "myConfig", persona };
      const client = await as(persona);
      const tenantId = str(rec((await client.get("/identity/me")).json).activeTenantId);
      const r = want(await client.get(ME), 200, ctx, "member config");
      const m = rec(r.json);
      expectThat(
        r,
        rec(m.academy).id === tenantId,
        { ...ctx, severity: "isolation" },
        "academy.id is the session's active academy",
        "isolation",
      );
      expectThat(r, rec(m.academy).status === "ok", ctx, "academy section ok");
      expectThat(
        r,
        Array.isArray(rec(m.modules).enabled) && Array.isArray(rec(m.modules).capabilities),
        ctx,
        "modules.enabled / capabilities",
      );
      expectThat(
        r,
        "plan" in rec(m.plan) && typeof rec(m.plan).readOnly === "boolean",
        ctx,
        "plan section",
      );
      const key = rec(m.payments).publishableKey;
      expectThat(
        r,
        key === null || str(key).startsWith("pk_"),
        ctx,
        "payments.publishableKey is null or a publishable key",
      );
      expectThat(
        r,
        typeof rec(m.locale).default === "string" && Array.isArray(rec(m.locale).supported),
        ctx,
        "locale section",
      );
      expectThat(r, ["latn", "arab"].includes(str(rec(m.locale).digits)), ctx, "digits latn|arab");
      expectThat(
        r,
        /private/.test(header(r, "cache-control") ?? "") &&
          /no-store/.test(header(r, "cache-control") ?? ""),
        ctx,
        `private, no-store (got ${header(r, "cache-control")})`,
      );
      expectThat(
        r,
        !SECRET_LOOKING.test(r.text),
        { ...ctx, severity: "isolation" },
        "no secret-looking value in the member config",
        "isolation",
      );
    });
  }

  test("ETag / 304 for the member config", async ({ as }) => {
    const ctx = { service: svc, endpoint: "myConfig", persona: "owner" };
    const owner = await as("owner");
    const first = want(await owner.get(ME), 200, ctx, "first");
    const etag = header(first, "etag") ?? "";
    expect(etag).toBeTruthy();
    const cached = want(
      await owner.get(ME, { headers: { "If-None-Match": etag } }),
      304,
      ctx,
      "current ETag",
    );
    expect(cached.text).toBe("");
    want(await owner.get(ME, { headers: { "If-None-Match": '"nope"' } }), 200, ctx, "stale ETag");
  });

  test("the session decides the academy: tenant B differs from A, spoofed hints are ignored", async ({
    as,
    tenantB,
  }) => {
    const ctx = {
      service: svc,
      endpoint: "myConfig",
      persona: "tenantB",
      severity: "isolation" as const,
    };
    const owner = await as("owner");
    const elite = str(rec((await owner.get("/identity/me")).json).activeTenantId);
    const b = want(await tenantB.get(ME), 200, ctx, "tenant B config");
    const bId = str(rec(rec(b.json).academy).id);
    expectThat(b, bId !== "" && bId !== elite, ctx, "B's config is B's academy", "isolation");
    const spoof = want(
      await tenantB.get(ME, {
        query: { tenantId: elite, tenant_id: elite },
        headers: { "X-Tenant-Id": elite, "X-Scope-Path": "elite" },
      }),
      200,
      ctx,
      "tenant B with A's id in query and headers",
    );
    expectThat(
      spoof,
      str(rec(rec(spoof.json).academy).id) === bId,
      ctx,
      "still B's academy",
      "isolation",
    );
    expectThat(
      spoof,
      !spoof.text.includes("Elite Sports Academy"),
      ctx,
      "nothing of A's branding in B's config",
      "isolation",
    );
  });

  test("the plan section follows the academy (Elite and Ace can differ)", async ({
    as,
    tenantB,
  }) => {
    const a = rec(rec((await (await as("owner")).get(ME)).json).plan);
    const b = rec(rec((await tenantB.get(ME)).json).plan);
    const ctx = { service: svc, endpoint: "myConfig", persona: "tenantB" };
    const planRes = await tenantB.get("/tenancy/plan");
    expectThat(
      planRes,
      (b.plan ?? null) === (rec(planRes.json).plan ?? null),
      ctx,
      "B's member config plan equals B's /tenancy/plan",
    );
    expect(typeof a.readOnly).toBe("boolean");
  });
});
