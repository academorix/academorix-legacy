import { newPublicId, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../../../../../lib/testing";
import { onAccountErasedDomains } from "../listeners/domain-erasure";
import { getOrm } from "../../../database/orm";

/*
 * An erased account's name stored on a custom domain it added is cleared in every academy; the
 * other member's name and the domain itself stay (audit 16 Nov, ADR 0030).
 */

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
    scopeConfig: { enabled: ["academy", "team"] },
  });
  await tenancy.setAcademyPlan(
    // Business includes custom domains; Pro needs the Own domain add-on since bf5dd6f6b6
    // "feat(tenancy): own domain is a priced add-on on every plan below Business (ACA-750)".
    { plan: "business", status: "active" },
    {
      authData: authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] }),
    },
  );
  return t;
}

describe("account erasure and custom domain names", () => {
  it("clears the erased member's name on the domains they added, in every academy, and nobody else's", async () => {
    const a = await academy("dea");
    const erased = newPublicId("user");
    const other = newPublicId("user");
    const as = (userID: string, name: string) => ({
      authData: authAs({
        tenantID: a.tenantId,
        userID,
        name,
        grants: [grant("owner", a.rootPath)],
      }),
    });
    const mine = await tenancy.addCustomDomain(
      { idempotencyKey: idem(), hostname: `a-${testSlug("de")}.example.com` },
      as(erased, "Mariam Saleh"),
    );
    const theirs = await tenancy.addCustomDomain(
      { idempotencyKey: idem(), hostname: `b-${testSlug("de")}.example.com` },
      as(other, "Omar Saleh"),
    );
    expect(mine.createdByName).toBe("Mariam Saleh");
    const first = await onAccountErasedDomains({ version: 1, userId: erased });
    expect(first.domains).toBeGreaterThanOrEqual(1);
    const list = (await tenancy.customDomains(as(other, "Omar Saleh"))).domains;
    expect(list.find((d) => d.id === mine.id)).toMatchObject({ createdByName: null });
    expect(list.find((d) => d.id === theirs.id)).toMatchObject({ createdByName: "Omar Saleh" });
    // Idempotent: a redelivery changes nothing more.
    expect((await onAccountErasedDomains({ version: 1, userId: erased })).domains).toBe(0);
    // RLS stays on: another academy's session sees none of these rows.
    const b = await academy("deb");
    const seen = await withTenant(await getOrm(), { tenantID: b.tenantId }, (em) =>
      em.execute<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM custom_domains WHERE hostname LIKE '%.example.com'`,
      ),
    );
    expect(seen[0]!.n).toBe(0);
    // ACA-750 (bf5dd6f6b6): on Pro, without the add-on, the custom domain is refused with its code.
    const bOwner = {
      authData: authAs({ tenantID: b.tenantId, grants: [grant("owner", b.rootPath)] }),
    };
    await tenancy.setAcademyPlan({ plan: "pro", status: "active" }, bOwner);
    const pro = await tenancy
      .addCustomDomain(
        { idempotencyKey: idem(), hostname: `c-${testSlug("de")}.example.com` },
        bOwner,
      )
      .then(
        () => null,
        (e: { code?: string; details?: { fields?: { field: string; message: string }[] } }) => e,
      );
    expect(pro?.code).toBe("failed_precondition");
    expect(pro?.details?.fields).toEqual([
      { field: "plan_feature", message: "customDomains" },
      { field: "code", message: "plan_feature_not_included" },
    ]);
  });
});
