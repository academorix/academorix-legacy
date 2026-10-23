import { describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../lib/testing";

/*
 * Changing the workspace address (launch feedback #28, ADR 0014 §2): owners only, format and
 * reserved words checked, a taken address refused, the old address resolves to the academy for
 * 90 days and stays unavailable to everyone else, and the academy may take it back.
 */

const provision = async (label: string) => {
  const slug = testSlug(label);
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${label} group`,
    slug,
    name: `${label} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  return {
    ...t,
    slug,
    owner: { authData: authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] }) },
    coach: { authData: authAs({ tenantID: t.tenantId, grants: [grant("coach", t.rootPath)] }) },
  };
};

describe("PUT /tenancy/workspace-slug", () => {
  it("moves the address, keeps the old one redirecting and reserved, and lets it be taken back", async () => {
    const a = await provision("mv");
    const b = await provision("other");
    const next = `${a.slug}-new`;

    await expect(
      tenancy.changeWorkspaceSlug({ idempotencyKey: idem(), slug: next }, a.coach),
    ).rejects.toMatchObject({ code: "permission_denied" });
    await expect(
      tenancy.changeWorkspaceSlug({ idempotencyKey: idem(), slug: "admin" }, a.owner),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      tenancy.changeWorkspaceSlug({ idempotencyKey: idem(), slug: b.slug }, a.owner),
    ).rejects.toMatchObject({ code: "already_exists" });

    const r = await tenancy.changeWorkspaceSlug({ idempotencyKey: idem(), slug: next }, a.owner);
    expect(r).toMatchObject({ slug: next, previousSlug: a.slug });
    const until = Date.parse(r.redirectsUntil ?? "");
    expect(Math.abs(until - (Date.now() + 90 * 86_400_000))).toBeLessThan(120_000);

    // The old address still finds the academy, answering with its new slug.
    expect((await tenancy.academyProfile({ slug: a.slug })).academy).toMatchObject({
      id: a.tenantId,
      slug: next,
    });
    // Nobody else can take it while it redirects.
    expect(await tenancy.workspaceSlugAvailability({ slug: a.slug })).toMatchObject({
      available: false,
      reason: "taken",
    });
    await expect(
      tenancy.changeWorkspaceSlug({ idempotencyKey: idem(), slug: a.slug }, b.owner),
    ).rejects.toMatchObject({ code: "already_exists" });

    // The academy itself can go back to it.
    expect(
      await tenancy.changeWorkspaceSlug({ idempotencyKey: idem(), slug: a.slug }, a.owner),
    ).toMatchObject({ slug: a.slug, previousSlug: next });
    expect((await tenancy.academyProfile({ slug: a.slug })).academy?.slug).toBe(a.slug);
    expect((await tenancy.academyProfile({ slug: next })).academy?.slug).toBe(a.slug);
  });
});
