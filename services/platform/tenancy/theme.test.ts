import { beforeAll, describe, expect, it } from "vitest";
import { config, files, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../lib/testing";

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
  favicon: null,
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

  it("the picked colour is the academy's brand colour everywhere (#18)", async () => {
    const C = await academy("thmc");
    await tenancy.saveTenantTheme(
      { idempotencyKey: idem(), theme: theme({ primary: "#2A0F0F" }) },
      C.owner,
    );
    const profile = (await tenancy.academyProfile({ tenantId: C.tenantId })).academy;
    expect(profile?.brandColor).toBe("#2A0F0F");
    const [summary] = (await tenancy.tenantSummaries({ ids: [C.tenantId] })).tenants;
    expect(summary?.brandColor).toBe("#2A0F0F");
  });

  it("accepts a brand colour near a status colour and stores only the brand colour", async () => {
    const G = await academy("thmg");
    for (const primary of ["#E1AF34", "oklch(0.55 0.2 28)"]) {
      const saved = await tenancy.saveTenantTheme(
        { idempotencyKey: idem(), theme: theme({ primary }) },
        G.owner,
      );
      expect(saved.theme?.primary).toMatch(/^oklch\(/);
      // Status colours are derived on every surface, never stored.
      expect(Object.keys(saved.theme ?? {}).sort()).toEqual(
        [
          "accent",
          "allowUserMode",
          "defaultMode",
          "favicon",
          "fontId",
          "logo",
          "primary",
          "radius",
        ].sort(),
      );
    }
  });

  it("refuses an unknown font, a bad radius and a bad logo with findings (1.2, 7.5)", async () => {
    for (const [over, finding] of [
      [{ fontId: "comic" }, "BRAND_TENANT_FONT_UNKNOWN"],
      [{ radius: "huge" }, "BRAND_TENANT_RADIUS_INVALID"],
      [{ logo: { light: "javascript:alert(1)", dark: null } }, "BRAND_TENANT_LOGO_INVALID"],
      [{ favicon: "data:image/png;base64,AAAA" }, "BRAND_TENANT_LOGO_INVALID"],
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

  it("refuses an accent that fails the contrast gate, with the reason, and stores nothing (L22)", async () => {
    type Refusal = {
      code?: string;
      message?: string;
      details?: { findings?: { code: string; subject: string; expected: string | null }[] };
    };
    const before = await tenancy.tenantTheme(A.owner);
    // A mid grey: neither white nor the dark ink holds 4.5:1 on the key.
    const err = await tenancy
      .saveTenantTheme({ idempotencyKey: idem(), theme: theme({ accent: "#7a7a7a" }) }, A.owner)
      .then(
        () => null,
        (e: unknown) => e as Refusal,
      );
    expect(err?.code).toBe("invalid_argument");
    const f = err?.details?.findings?.[0];
    expect(f?.code).toBe("CONTRAST_UNRESOLVABLE");
    expect(f?.subject).toBe("accent");
    expect(f?.expected).toMatch(/^4\.5:1 key text on key face/);
    expect(err?.message).toMatch(/key text/);
    // The refusal stored nothing: the academy's theme reads exactly as before (lead, wave 9).
    expect(await tenancy.tenantTheme(A.owner)).toEqual(before);
    const saved = await tenancy.saveTenantTheme(
      { idempotencyKey: idem(), theme: theme({ accent: "#0b6e4f" }) },
      A.owner,
    );
    expect(saved.theme?.accent).toContain("oklch");
  });

  it("accepts a pale accent: the key's ledge and the links are deeper shades of it (colour roles)", async () => {
    const saved = await tenancy.saveTenantTheme(
      { idempotencyKey: idem(), theme: theme({ accent: "#d9f99d" }) },
      A.owner,
    );
    expect(saved.theme?.accent).toContain("oklch");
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
    const own = await academy("thlogo");
    const doc = await files.requestUpload(
      {
        idempotencyKey: idem(),
        purpose: "document",
        name: "x.pdf",
        mime: "application/pdf",
        sizeBytes: 10,
      },
      own.owner,
    );
    expect(
      await code(
        tenancy.saveTenantTheme(
          { idempotencyKey: idem(), theme: theme({ logo: { light: doc.file.id, dark: null } }) },
          own.owner,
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
      own.owner,
    );
    expect(
      await code(
        tenancy.saveTenantTheme(
          { idempotencyKey: idem(), theme: theme({ logo: { light: logo.file.id, dark: null } }) },
          own.owner,
        ),
      ),
    ).toBe("failed_precondition");
    // An https logo needs no file.
    const ok = await tenancy.saveTenantTheme(
      {
        idempotencyKey: idem(),
        theme: theme({ logo: { light: "https://cdn.example/l.png", dark: null } }),
      },
      own.owner,
    );
    expect(ok.theme?.logo.light).toBe("https://cdn.example/l.png");
    // The favicon follows the same rule: a document upload is refused, https is kept.
    expect(
      await code(
        tenancy.saveTenantTheme(
          { idempotencyKey: idem(), theme: theme({ favicon: doc.file.id }) },
          own.owner,
        ),
      ),
    ).toBe("invalid_argument");
    const icon = await tenancy.saveTenantTheme(
      { idempotencyKey: idem(), theme: theme({ favicon: "https://cdn.example/i.png" }) },
      own.owner,
    );
    expect(icon.theme?.favicon).toBe("https://cdn.example/i.png");
    expect((await tenancy.tenantTheme(own.owner)).theme?.favicon).toBe("https://cdn.example/i.png");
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
