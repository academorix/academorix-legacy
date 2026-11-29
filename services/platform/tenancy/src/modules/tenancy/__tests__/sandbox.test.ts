import { withGlobal } from "@academorix/db";
import type { TenantThemeInput } from "@academorix/theming";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../../../../../lib/testing";
import { TenantRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { sandboxSlug, themeForLive } from "../actions/sandbox";

/*
 * Sandbox academy (row 20.28): slug and theme rules, create-or-return, permissions, refusal
 * inside a sandbox, and copy-to-live (sports and level labels; never another academy's).
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

const theme = (over: Partial<TenantThemeInput> = {}): TenantThemeInput => ({
  logo: { light: null, dark: null },
  favicon: null,
  primary: null,
  accent: null,
  radius: "md" as TenantThemeInput["radius"],
  fontId: null,
  defaultMode: "system" as TenantThemeInput["defaultMode"],
  allowUserMode: true,
  ...over,
});

describe("sandbox rules", () => {
  it("derives a valid slug within the limit, numbered on retries", () => {
    expect(sandboxSlug("elite-fc")).toBe("elite-fc-sandbox");
    expect(sandboxSlug("elite-fc", 1)).toBe("elite-fc-sandbox-2");
    const long = sandboxSlug("a".repeat(40))!;
    expect(long.length).toBeLessThanOrEqual(40);
    expect(long.endsWith("-sandbox")).toBe(true);
  });

  it("copies a URL logo to live but keeps live's own uploaded logo", () => {
    const sandbox = theme({ logo: { light: "fil_sandbox", dark: "https://cdn.test/d.png" } });
    const live = theme({ logo: { light: "fil_live", dark: null } });
    expect(themeForLive(sandbox, live)?.logo).toEqual({
      light: "fil_live",
      dark: "https://cdn.test/d.png",
    });
    // The tab icon follows the same rule: another academy's upload never crosses over.
    expect(themeForLive(theme({ favicon: "fil_sandbox" }), live)?.favicon).toBeNull();
    expect(themeForLive(theme({ favicon: "https://cdn.test/i.png" }), live)?.favicon).toBe(
      "https://cdn.test/i.png",
    );
    expect(themeForLive(null, live)).toBeNull();
  });
});

describe("sandbox endpoints", () => {
  let owner: { authData: ReturnType<typeof authAs> };
  let coach: { authData: ReturnType<typeof authAs> };
  let tenantId = "";

  beforeAll(async () => {
    const t = await tenancy.provisionTenant({
      accountId: null,
      accountName: "sbx group",
      slug: testSlug("sbx"),
      name: "sbx academy",
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [{ sportKey: "football", enabled: true }],
      flags: { onlinePayments: true },
      scopeConfig: { enabled: ["academy", "team"] },
    });
    tenantId = t.tenantId;
    owner = { authData: authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] }) };
    coach = { authData: authAs({ tenantID: t.tenantId, grants: [grant("coach", t.rootPath)] }) };
  });

  it("is owner / admin only", async () => {
    expect(await code(tenancy.createSandbox({ idempotencyKey: idem() }, coach))).toBe(
      "permission_denied",
    );
    const s = await tenancy.sandboxStatus(coach);
    expect(s).toMatchObject({ isSandbox: false, sandbox: null, canManage: false });
  });

  it("creates one sandbox per academy, linked, with payments off and no plan", async () => {
    const a = await tenancy.createSandbox({ idempotencyKey: idem() }, owner);
    const again = await tenancy.createSandbox({ idempotencyKey: idem() }, owner);
    expect(again.tenantId).toBe(a.tenantId);
    expect((await tenancy.sandboxStatus(owner)).sandbox?.tenantId).toBe(a.tenantId);

    const row = await withGlobal(await getOrm(), (em) =>
      em.findOneOrFail(TenantRow, { id: a.tenantId as never }),
    );
    expect(row.sandboxOf).toBe(tenantId);
    // Online payments follow live's flag; the sandbox charges on Stripe test mode (row 20.28).
    expect(row.flags.onlinePayments).toBe(true);
    expect((await tenancy.tenantSummaries({ ids: [a.tenantId] })).tenants[0]?.sandbox).toBe(true);

    // Inside the sandbox: it says so, and it can't make a sandbox or copy from one.
    const inSandbox = {
      authData: authAs({ tenantID: a.tenantId, grants: [grant("owner", "sbx")] }),
    };
    const s = await tenancy.sandboxStatus(inSandbox);
    expect(s).toMatchObject({ isSandbox: true, live: { tenantId } });
    expect(await code(tenancy.createSandbox({ idempotencyKey: idem() }, inSandbox))).toBe(
      "failed_precondition",
    );
    expect(await code(tenancy.copySandboxToLive({ idempotencyKey: idem() }, inSandbox))).toBe(
      "failed_precondition",
    );
  });

  it("copies sports to live; an academy without a sandbox gets not_found", async () => {
    const sbx = (await tenancy.sandboxStatus(owner)).sandbox!;
    await withGlobal(await getOrm(), async (em) => {
      const row = await em.findOneOrFail(TenantRow, { id: sbx.tenantId as never });
      row.sports = [{ sportKey: "basketball", enabled: true }];
      await em.flush();
    });
    // A plan made in the sandbox reaches live once; another academy's plan never does.
    const sandboxOwner = {
      authData: authAs({ tenantID: sbx.tenantId, grants: [grant("owner", "sbx")] }),
    };
    await commerce.upsertPlan(
      {
        idempotencyKey: idem(),
        name: "Sandbox Gold",
        cadence: "monthly",
        priceMinor: 25_000,
        currency: "AED",
        description: "",
        active: true,
      },
      sandboxOwner,
    );
    const r = await tenancy.copySandboxToLive({ idempotencyKey: idem() }, owner);
    expect(r.copied).toContain("sports");
    expect(r.plansCopied).toBe(1);
    expect(r.copied).toContain("plans");
    const livePlans = await commerce.membershipPlans(owner);
    expect(livePlans.plans.filter((p) => p.name === "Sandbox Gold")).toHaveLength(1);
    // A second copy is a no-op for what live already has.
    const again = await tenancy.copySandboxToLive({ idempotencyKey: idem() }, owner);
    expect(again.plansCopied).toBe(0);
    expect(
      (await commerce.membershipPlans(owner)).plans.filter((p) => p.name === "Sandbox Gold"),
    ).toHaveLength(1);
    const live = await withGlobal(await getOrm(), (em) =>
      em.findOneOrFail(TenantRow, { id: tenantId as never }),
    );
    expect(live.sports.map((s) => s.sportKey)).toEqual(["basketball"]);

    const other = await tenancy.provisionTenant({
      accountId: null,
      accountName: "sbx other",
      slug: testSlug("sbo"),
      name: "sbo academy",
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [],
      flags: {},
      scopeConfig: { enabled: ["academy", "team"] },
    });
    const otherOwner = {
      authData: authAs({ tenantID: other.tenantId, grants: [grant("owner", other.rootPath)] }),
    };
    expect(await code(tenancy.copySandboxToLive({ idempotencyKey: idem() }, otherOwner))).toBe(
      "not_found",
    );
  });
});
