import { beforeAll, describe, expect, it, vi } from "vitest";
import { config, files, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../../../../../lib/testing";
import { auditRecorded } from "../../../../../audit/src/infra/topics";
import { operatorAuth } from "../../../../../config/src/__tests__/test-world";
import { canonicalJson, readDraft, startsStagingSession } from "../actions/theme-draft";

/*
 * The staged theme of the Website editor's Brand tab (plan sites-builder-2026-11-12 §7.2, review
 * F7): `/tenancy/theme/draft` validates exactly as PATCH /tenancy/theme, never paints the live
 * brand, is idempotent and tenant-isolated; `applyThemeDraft` runs as the caller, re-checks
 * permission and base version, writes through the same path and clears the draft; everything
 * refuses with `sites.builder` off.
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
    /** Website rights only: may read the staged brand, never change it. */
    web: {
      authData: authAs({
        tenantID: t.tenantId,
        grants: [{ ...grant("owner", t.rootPath), role: null, permission: "site.content.edit" }],
      }),
    },
  };
}

type Academy = Awaited<ReturnType<typeof academy>>;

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

const stage = async (x: Academy, over: Record<string, unknown> = {}, key = idem()) => {
  const { baseVersion } = await tenancy.themeDraft(x.owner);
  return tenancy.stageThemeDraft({ idempotencyKey: key, theme: theme(over), baseVersion }, x.owner);
};

let A: Academy;
let B: Academy;

beforeAll(async () => {
  A = await academy("tdra");
  B = await academy("tdrb");
});

describe("staged theme: read and stage", () => {
  it("starts empty; brand editors may stage, website editors read, others nothing", async () => {
    expect(await tenancy.themeDraft(B.owner)).toEqual({
      draft: null,
      baseVersion: 0,
      canEdit: true,
      stale: false,
    });
    expect(await tenancy.themeDraft(B.web)).toMatchObject({ draft: null, canEdit: false });
    expect(await code(tenancy.themeDraft(B.coach))).toBe("permission_denied");
    expect(
      await code(
        tenancy.stageThemeDraft({ idempotencyKey: idem(), theme: theme(), baseVersion: 0 }, B.web),
      ),
    ).toBe("permission_denied");
  });

  it("stages without touching the live brand; colours as oklch", async () => {
    const staged = await stage(A, { primary: "#0F766E" });
    expect(staged.draft?.primary).toMatch(/^oklch\(/);
    expect(staged.canEdit).toBe(true);
    expect(staged.stale).toBe(false);
    expect((await tenancy.tenantTheme(A.owner)).theme).toBeNull();
    expect((await tenancy.themeDraft(A.owner)).draft).toEqual(staged.draft);
  });

  it("refuses what PATCH /tenancy/theme refuses, with the same findings", async () => {
    for (const [over, finding] of [
      [{ fontId: "comic" }, "BRAND_TENANT_FONT_UNKNOWN"],
      [{ radius: "huge" }, "BRAND_TENANT_RADIUS_INVALID"],
      [{ defaultMode: "dusk" }, "BRAND_TENANT_MODE_INVALID"],
      [{ logo: { light: "javascript:alert(1)", dark: null } }, "BRAND_TENANT_LOGO_INVALID"],
    ] as const) {
      type Refusal = { code?: string; details?: { findings?: { code: string }[] } };
      const err = await stage(A, over).then(
        () => null,
        (e: unknown) => e as Refusal,
      );
      expect(err?.code, finding).toBe("invalid_argument");
      expect(err?.details?.findings?.[0]?.code).toBe(finding);
    }
  });

  it("a staged logo must be an academy-logo upload, and is not attached until Publish", async () => {
    const C = await academy("tdrlogo");
    const doc = await files.requestUpload(
      {
        idempotencyKey: idem(),
        purpose: "document",
        name: "x.pdf",
        mime: "application/pdf",
        sizeBytes: 10,
      },
      C.owner,
    );
    expect(await code(stage(C, { logo: { light: doc.file.id, dark: null } }))).toBe(
      "invalid_argument",
    );
  });

  it("is idempotent, and refuses a stage based on an out-of-date brand", async () => {
    const C = await academy("tdridem");
    const key = idem();
    const first = await stage(C, { primary: "#7A3FD1" }, key);
    const replay = await stage(C, { primary: "#0E7C66" }, key);
    expect(replay).toEqual(first);
    // The old Branding page saves meanwhile: the editor's base is gone.
    const { baseVersion } = await tenancy.themeDraft(C.owner);
    await tenancy.saveTenantTheme({ idempotencyKey: idem(), theme: theme() }, C.owner);
    expect(
      await code(
        tenancy.stageThemeDraft(
          { idempotencyKey: idem(), theme: theme({ primary: "#0E7C66" }), baseVersion },
          C.owner,
        ),
      ),
    ).toBe("aborted");
    // Reloaded: the draft shows as stale, and staging again rebases it.
    const reloaded = await tenancy.themeDraft(C.owner);
    expect(reloaded.stale).toBe(true);
    expect(reloaded.baseVersion).toBeGreaterThan(baseVersion);
    const rebased = await tenancy.stageThemeDraft(
      {
        idempotencyKey: idem(),
        theme: theme({ primary: "#0E7C66" }),
        baseVersion: reloaded.baseVersion,
      },
      C.owner,
    );
    expect(rebased.stale).toBe(false);
  });

  it("discard: brand editors only; the draft is gone", async () => {
    const C = await academy("tdrdel");
    await stage(C);
    expect(await code(tenancy.discardThemeDraft({ idempotencyKey: idem() }, C.web))).toBe(
      "permission_denied",
    );
    const gone = await tenancy.discardThemeDraft({ idempotencyKey: idem() }, C.owner);
    expect(gone.draft).toBeNull();
    expect((await tenancy.themeDraft(C.owner)).draft).toBeNull();
  });
});

describe("staged theme: apply at Publish (as the caller)", () => {
  it("applies through the theme write, clears the draft, and applies once per key", async () => {
    const C = await academy("tdrapply");
    const staged = await stage(C, { primary: "#2A0F0F", radius: "none" });
    const key = idem();
    expect(await tenancy.applyThemeDraft({ idempotencyKey: key }, C.owner)).toEqual({
      applied: true,
    });
    const live = await tenancy.tenantTheme(C.coach);
    expect(live.theme).toEqual(staged.draft);
    // The same write as PATCH /tenancy/theme: the brand colour mirror follows.
    expect((await tenancy.academyProfile({ tenantId: C.tenantId })).academy?.brandColor).toBe(
      "#2A0F0F",
    );
    expect((await tenancy.themeDraft(C.owner)).draft).toBeNull();
    // A retried Publish replays; a new one finds nothing staged.
    expect(await tenancy.applyThemeDraft({ idempotencyKey: key }, C.owner)).toEqual({
      applied: true,
    });
    expect(await tenancy.applyThemeDraft({ idempotencyKey: idem() }, C.owner)).toEqual({
      applied: false,
    });
  });

  it("over a saved brand: the stored draft reads as current, and applies", async () => {
    // The draft's `base` round-trips through jsonb (keys reordered); it must still equal the
    // published brand, or every draft over a saved brand would be stale and never apply.
    const C = await academy("tdrbase");
    await tenancy.saveTenantTheme(
      { idempotencyKey: idem(), theme: theme({ primary: "#9D174D", radius: "sm" }) },
      C.owner,
    );
    const staged = await stage(C, { primary: "#065F46" });
    expect(staged.stale).toBe(false);
    expect((await tenancy.themeDraft(C.owner)).stale).toBe(false);
    expect(await tenancy.applyThemeDraft({ idempotencyKey: idem() }, C.owner)).toEqual({
      applied: true,
    });
    expect((await tenancy.tenantTheme(C.owner)).theme).toEqual(staged.draft);
  });

  it("refuses a staged brand the Branding page overtook; the draft is kept", async () => {
    const C = await academy("tdrstale");
    await stage(C, { primary: "#065F46" });
    await tenancy.saveTenantTheme(
      { idempotencyKey: idem(), theme: theme({ primary: "#9D174D" }) },
      C.owner,
    );
    const before = (await tenancy.tenantTheme(C.owner)).theme;
    expect(await code(tenancy.applyThemeDraft({ idempotencyKey: idem() }, C.owner))).toBe(
      "aborted",
    );
    expect((await tenancy.tenantTheme(C.owner)).theme).toEqual(before);
    expect((await tenancy.themeDraft(C.owner)).draft).not.toBeNull();
  });

  it("tenancy decides: no brand permission, no apply", async () => {
    const C = await academy("tdrperm");
    await stage(C);
    for (const who of [C.web, C.coach])
      expect(await code(tenancy.applyThemeDraft({ idempotencyKey: idem() }, who))).toBe(
        "permission_denied",
      );
    expect((await tenancy.tenantTheme(C.owner)).theme).toBeNull();
  });

  it("isolation: another academy never reads, applies or discards A's staged brand", async () => {
    const staged = await stage(A, { primary: "#1E3A8A" });
    // B's owner reads B's own (empty) draft: A's never appears.
    expect((await tenancy.themeDraft(B.owner)).draft).toBeNull();
    // B's apply and discard act on B only.
    expect(await tenancy.applyThemeDraft({ idempotencyKey: idem() }, B.owner)).toEqual({
      applied: false,
    });
    await tenancy.discardThemeDraft({ idempotencyKey: idem() }, B.owner);
    expect((await tenancy.themeDraft(A.owner)).draft).toEqual(staged.draft);
    expect((await tenancy.tenantTheme(A.owner)).theme).toBeNull();
    expect((await tenancy.tenantTheme(B.owner)).theme).toBeNull();
  });
});

describe("staged theme: flag off (plan §11)", () => {
  it("every endpoint refuses with sites.builder off; PATCH /tenancy/theme works as before", async () => {
    const C = await academy("tdroff");
    await stage(C);
    await config.setFlagOverride(
      {
        idempotencyKey: idem(),
        layer: "tenant",
        tenantId: C.tenantId,
        key: "sites.builder",
        value: false,
        reason: "test",
      },
      { authData: operatorAuth() },
    );
    expect(await code(tenancy.themeDraft(C.owner))).toBe("failed_precondition");
    expect(
      await code(
        tenancy.stageThemeDraft(
          { idempotencyKey: idem(), theme: theme(), baseVersion: 0 },
          C.owner,
        ),
      ),
    ).toBe("failed_precondition");
    expect(await code(tenancy.discardThemeDraft({ idempotencyKey: idem() }, C.owner))).toBe(
      "failed_precondition",
    );
    expect(await code(tenancy.applyThemeDraft({ idempotencyKey: idem() }, C.owner))).toBe(
      "failed_precondition",
    );
    const saved = await tenancy.saveTenantTheme(
      { idempotencyKey: idem(), theme: theme({ primary: "#2A0F0F" }) },
      C.owner,
    );
    expect(saved.theme?.primary).toMatch(/^oklch\(/);
  });
});

describe("pure: the stored draft", () => {
  it("compares themes whatever their key order (jsonb reorders keys)", () => {
    const wire = theme({ logo: { light: "https://x.test/l.png", dark: null } });
    const reordered: Record<string, unknown> = Object.fromEntries(Object.entries(wire).reverse());
    reordered.logo = { dark: null, light: "https://x.test/l.png" };
    expect(JSON.stringify(reordered)).not.toBe(JSON.stringify(wire));
    expect(canonicalJson(reordered)).toBe(canonicalJson(wire));
    expect(canonicalJson({ ...wire, primary: "#000000" })).not.toBe(canonicalJson(wire));
    expect(canonicalJson(null)).toBe("null");
  });

  it("reads only the shape it wrote", () => {
    const t = theme();
    expect(readDraft(null)).toBeNull();
    expect(readDraft({ version: 2, theme: t, baseVersion: 1, base: null })).toBeNull();
    expect(readDraft({ version: 1, theme: "x", baseVersion: 1, base: null })).toBeNull();
    expect(readDraft({ version: 1, theme: t, baseVersion: -1, base: null })).toBeNull();
    expect(readDraft({ version: 1, theme: t, baseVersion: 3, base: null })).toEqual({
      version: 1,
      theme: t,
      baseVersion: 3,
      base: null,
    });
  });
});

describe("staged theme: one audit per editing session", () => {
  it("many staged edits write one row; discard and the next session each write another", async () => {
    const S = await academy("tdraud");
    // Asserted on what tenancy publishes (the audit service records it asynchronously).
    const publish = vi.spyOn(auditRecorded, "publish");
    const stagedRows = () =>
      publish.mock.calls
        .map(([m]) => m)
        .filter((m) => m.tenantId === S.tenantId && m.target.label === "Branding (staged)");
    try {
      await stage(S, { primary: "#0F766E" });
      await stage(S, { primary: "#0E7490" });
      await stage(S, { primary: "#1D4ED8" });
      expect(stagedRows()).toHaveLength(1);

      await tenancy.discardThemeDraft({ idempotencyKey: idem() }, S.owner);
      expect(stagedRows()).toHaveLength(2); // the discard, audited every time

      await stage(S, { primary: "#0F766E" }); // a new session after the clear
      expect(stagedRows()).toHaveLength(3);
    } finally {
      publish.mockRestore();
    }
  });

  it("startsStagingSession: first stage, after 30 minutes idle, never inside a session", () => {
    const now = Date.parse("2026-11-12T10:00:00Z");
    const at = (minutesAgo: number) => ({
      stagedAt: new Date(now - minutesAgo * 60_000).toISOString(),
    });
    expect(startsStagingSession(null, now)).toBe(true);
    expect(startsStagingSession({}, now)).toBe(true); // staged before the stamp existed
    expect(startsStagingSession(at(0.01), now)).toBe(false);
    expect(startsStagingSession(at(30), now)).toBe(false);
    expect(startsStagingSession(at(31), now)).toBe(true);
    expect(startsStagingSession({ stagedAt: "garbage" }, now)).toBe(true);
  });
});
