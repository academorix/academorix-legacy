import { fromPublicId, withGlobal } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { config, files, settings, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { getOrm } from "./orm";

/*
 * Spec 043: the academy theme (GET/PATCH /tenancy/theme) — validated with @academorix/theming,
 * colours stored as oklch, `settings.tenant.edit` only, idempotent, tenant-isolated.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

async function academy(tag: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${tag} group`,
    slug: testSlug(tag),
    name: `${tag} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  return {
    ...t,
    owner: { authData: authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] }) },
    coach: { authData: authAs({ tenantID: t.tenantId, grants: [grant("coach", t.rootPath)] }) },
  };
}

const theme = (over: Record<string, unknown> = {}) => ({
  logo: { light: null, dark: null },
  primary: "#1D4ED8",
  accent: null,
  radius: "lg",
  fontId: "geist",
  defaultMode: "system",
  allowUserMode: true,
  ...over,
});

let A: Awaited<ReturnType<typeof academy>>;
let B: Awaited<ReturnType<typeof academy>>;

beforeAll(async () => {
  A = await academy("thma");
  B = await academy("thmb");
});

describe("academy theme", () => {
  it("starts as the baseline; any member reads it", async () => {
    const r = await tenancy.tenantTheme(B.coach);
    expect(r).toMatchObject({ tenantId: B.tenantId, theme: null, canEdit: false });
  });

  it("owner saves: colours normalised to oklch, readable by members (1.1, 7.4)", async () => {
    const saved = await tenancy.saveTenantTheme(
      { idempotencyKey: idem(), theme: theme() },
      A.owner,
    );
    expect(saved.theme?.primary).toMatch(/^oklch\(/);
    expect(saved.theme).toMatchObject({ radius: "lg", fontId: "geist", defaultMode: "system" });
    const read = await tenancy.tenantTheme(A.coach);
    expect(read.theme).toEqual(saved.theme);
    expect(read.canEdit).toBe(false);
  });

  it("refuses a semantic conflict, an unknown font and a bad radius with findings (1.2, 1.3, 7.5)", async () => {
    for (const [over, finding] of [
      [{ primary: "oklch(0.55 0.2 28)" }, "BRAND_TENANT_SEMANTIC_CONFLICT"],
      [{ fontId: "comic" }, "BRAND_TENANT_FONT_UNKNOWN"],
      [{ radius: "huge" }, "BRAND_TENANT_RADIUS_INVALID"],
      [{ logo: { light: "javascript:alert(1)", dark: null } }, "BRAND_TENANT_LOGO_INVALID"],
    ] as const) {
      type Refusal = { code?: string; details?: { findings?: { code: string }[] } };
      const err = await tenancy
        .saveTenantTheme({ idempotencyKey: idem(), theme: theme(over) }, A.owner)
        .then(
          () => null,
          (e: unknown) => e as Refusal,
        );
      expect(err?.code).toBe("invalid_argument");
      expect(err?.details?.findings?.[0]?.code).toBe(finding);
    }
  });

  it("only settings.tenant.edit may save", async () => {
    expect(
      await code(tenancy.saveTenantTheme({ idempotencyKey: idem(), theme: theme() }, A.coach)),
    ).toBe("permission_denied");
  });

  it("is idempotent: a replay returns the first answer and does not write again", async () => {
    const key = idem();
    const first = await tenancy.saveTenantTheme(
      { idempotencyKey: key, theme: theme({ primary: "#7A3FD1" }) },
      A.owner,
    );
    const replay = await tenancy.saveTenantTheme(
      { idempotencyKey: key, theme: theme({ primary: "#0E7C66" }) },
      A.owner,
    );
    expect(replay).toEqual(first);
    expect((await tenancy.tenantTheme(A.owner)).theme?.primary).toBe(first.theme?.primary);
  });

  it("reset (null) returns the academy to the Academorix baseline (7.6)", async () => {
    await tenancy.saveTenantTheme({ idempotencyKey: idem(), theme: null }, B.owner);
    expect((await tenancy.tenantTheme(B.owner)).theme).toBeNull();
  });

  it("isolation: B's owner never reads or writes A's theme", async () => {
    await tenancy.saveTenantTheme(
      { idempotencyKey: idem(), theme: theme({ primary: "#7A3FD1" }) },
      A.owner,
    );
    const aTheme = (await tenancy.tenantTheme(A.owner)).theme;
    await tenancy.saveTenantTheme(
      { idempotencyKey: idem(), theme: theme({ primary: "#0E7C66", radius: "none" }) },
      B.owner,
    );
    expect((await tenancy.tenantTheme(A.owner)).theme).toEqual(aTheme);
    expect((await tenancy.tenantTheme(B.owner)).theme?.radius).toBe("none");
    expect((await tenancy.tenantTheme(B.owner)).tenantId).toBe(B.tenantId);
  });

  it("an uploaded logo must be the caller's own academy-logo upload (S.34)", async () => {
    const A = await academy("thlogo");
    const doc = await files.requestUpload(
      {
        idempotencyKey: idem(),
        purpose: "document",
        name: "x.pdf",
        mime: "application/pdf",
        sizeBytes: 10,
      },
      A.owner,
    );
    expect(
      await code(
        tenancy.saveTenantTheme(
          { idempotencyKey: idem(), theme: theme({ logo: { light: doc.file.id, dark: null } }) },
          A.owner,
        ),
      ),
    ).toBe("invalid_argument");
    // A real academy-logo slot that was never uploaded can't be attached either.
    const logo = await files.requestUpload(
      {
        idempotencyKey: idem(),
        purpose: "brand_logo",
        name: "logo.png",
        mime: "image/png",
        sizeBytes: 10,
      },
      A.owner,
    );
    expect(
      await code(
        tenancy.saveTenantTheme(
          { idempotencyKey: idem(), theme: theme({ logo: { light: logo.file.id, dark: null } }) },
          A.owner,
        ),
      ),
    ).toBe("failed_precondition");
    // An https logo needs no file.
    const ok = await tenancy.saveTenantTheme(
      {
        idempotencyKey: idem(),
        theme: theme({ logo: { light: "https://cdn.example/l.png", dark: null } }),
      },
      A.owner,
    );
    expect(ok.theme?.logo.light).toBe("https://cdn.example/l.png");
  });

  it("is gated by the academyBranding entitlement (S.84); a reset stays allowed", async () => {
    const C = await academy("thmc");
    expect((await tenancy.tenantTheme(C.owner)).canEdit).toBe(true);
    const operator = {
      ...authAs({ tenantID: null, operator: true }),
      secondFactor: "totp" as const,
    };
    await config.setFlagOverride(
      {
        idempotencyKey: idem(),
        layer: "tenant",
        tenantId: C.tenantId,
        key: "academyBranding",
        value: false,
        reason: "entitlement test",
      },
      { authData: operator },
    );
    expect((await tenancy.tenantTheme(C.owner)).canEdit).toBe(false);
    expect(
      await code(tenancy.saveTenantTheme({ idempotencyKey: idem(), theme: theme() }, C.owner)),
    ).toBe("failed_precondition");
    expect(
      (await tenancy.saveTenantTheme({ idempotencyKey: idem(), theme: null }, C.owner)).theme,
    ).toBeNull();
  });
});

describe("storage in the Settings Service (spec 049, task 9)", () => {
  it("is the tenant-scope key branding.theme; a reset clears it", async () => {
    const D = await academy("thmd");
    await tenancy.saveTenantTheme({ idempotencyKey: idem(), theme: theme() }, D.owner);
    const key = await settings.effectiveValue(
      { key: "branding.theme", scope: "tenant" },
      { authData: D.owner.authData },
    );
    expect(key).toMatchObject({ source: "tenant", overridden: true });
    expect((key.value as { radius: string }).radius).toBe("lg");
    // The public summaries (email, sign-in) read the same value.
    const sums = await tenancy.tenantSummaries({ ids: [D.tenantId] });
    expect(sums.tenants[0]!.theme).toMatchObject({ radius: "lg", defaultMode: "system" });
    await tenancy.saveTenantTheme({ idempotencyKey: idem(), theme: null }, D.owner);
    expect((await tenancy.tenantSummaries({ ids: [D.tenantId] })).tenants[0]!.theme).toBeNull();
  });

  it("moves a pre-049 tenants.theme column on read and by the sweep, never over a newer save", async () => {
    const E = await academy("thme");
    const F = await academy("thmf");
    const legacy = { version: 1, ...theme({ primary: "oklch(0.5 0.1 250)", radius: "full" }) };
    const orm = await getOrm();
    await withGlobal(orm, (em) =>
      em.execute(`UPDATE tenants SET theme = ?::jsonb WHERE id = ANY(?::uuid[])`, [
        JSON.stringify(legacy),
        `{${[E.tenantId, F.tenantId].map((t) => fromPublicId("tenant", t)).join(",")}}`,
      ]),
    );
    // A summary before any move still shows the academy's theme (the column is the fallback).
    expect((await tenancy.tenantSummaries({ ids: [F.tenantId] })).tenants[0]!.theme?.radius).toBe(
      "full",
    );
    // A member's read moves E's.
    expect((await tenancy.tenantTheme(E.owner)).theme?.radius).toBe("full");
    // The sweep moves the rest and leaves the column empty.
    await tenancy.moveThemes();
    const left = await withGlobal(orm, (em) =>
      em.execute<{ n: string }[]>(
        `SELECT count(*)::text AS n FROM tenants WHERE theme IS NOT NULL AND id = ANY(?::uuid[])`,
        [`{${[E.tenantId, F.tenantId].map((t) => fromPublicId("tenant", t)).join(",")}}`],
      ),
    );
    expect(left[0]!.n).toBe("0");
    expect((await tenancy.tenantTheme(F.owner)).theme?.radius).toBe("full");
  });
});
