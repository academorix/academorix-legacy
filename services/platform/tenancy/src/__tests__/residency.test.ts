import { DATA_REGION_REGISTRY, type DataRegion } from "@academorix/domain";
import { withGlobal } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { currentRegion } from "../../../../lib/env-config";
import { residencyDecision, resolveRegionCell } from "../../../../lib/region-cell";
import { authAs, testSlug } from "../../../../lib/testing";
import { TenantRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";

/*
 * ACA-193: the residency guard. Every academy in this cell (the seed and the tests' own) lives in
 * the region the cell serves, so enforcement on refuses none of them; an academy recorded in
 * another region is logged with enforcement off and refused with it on.
 */

const codeOf = (e: unknown) =>
  ((e as { details?: { fields?: { field: string; message: string }[] } }).details?.fields ?? [])
    .map((f) => f.message)
    .join(",");

async function academy(label: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `Residency ${label}`,
    slug: testSlug(label),
    name: `Residency ${label}`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  return {
    ...t,
    auth: authAs({ tenantID: t.tenantId, userID: "usr_residency", name: "Residency" }),
  };
}

describe("residency guard (ACA-193)", () => {
  it("every academy in this cell is in the served region: enforcement refuses none", async () => {
    await academy("residency-seed");
    const tenants = await withGlobal(await getOrm(), (em) => em.find(TenantRow, {}));
    expect(tenants.length).toBeGreaterThan(0);
    for (const t of tenants)
      expect(
        residencyDecision({
          tenantRegion: t.dataRegion,
          servedRegion: currentRegion().id,
          enforce: true,
        }).kind,
      ).toBe("allow");
  });

  it("a same-region call is allowed with enforcement on", async () => {
    const a = await academy("residency-same");
    expect(await tenancy.residencyCheck({ enforce: true }, { authData: a.auth })).toEqual({
      decision: "allow",
    });
  });

  it("a cross-region call is logged when off and refused when on", async () => {
    const a = await academy("residency-cross");
    // The academy's row says KSA (as a moved or mis-placed academy would); this cell serves the UAE.
    await withGlobal(await getOrm(), (em) =>
      em.nativeUpdate(TenantRow, { id: a.tenantId as never }, { dataRegion: "ksa" }),
    );
    try {
      expect(await tenancy.residencyCheck({ enforce: false }, { authData: a.auth })).toEqual({
        decision: "log",
      });
      const refused = await tenancy
        .residencyCheck({ enforce: true }, { authData: a.auth })
        .catch((e: unknown) => e);
      expect(codeOf(refused)).toContain("tenancy_residency_cross_region");
    } finally {
      await withGlobal(await getOrm(), (em) =>
        em.nativeUpdate(TenantRow, { id: a.tenantId as never }, { dataRegion: "uae" }),
      );
    }
  });
});

describe("region-cell resolver", () => {
  const uae = DATA_REGION_REGISTRY.find((r) => r.id === "uae")!;
  const ksaLive: DataRegion = {
    ...DATA_REGION_REGISTRY.find((r) => r.id === "ksa")!,
    status: "live",
    environments: [{ name: "prod-ksa", stage: "production", role: "primary" }],
  };

  it("resolves a region to its primary cell for the stage", () => {
    expect(resolveRegionCell("ksa", "production", [uae, ksaLive]).cell).toBe("prod-ksa");
    expect(resolveRegionCell("ksa", "staging", [uae, ksaLive]).cell).toBeNull();
    expect(resolveRegionCell("eu", "production", [uae, ksaLive])).toEqual({
      region: "eu",
      entry: null,
      cell: null,
    });
  });

  it("no tenant, or the same region, is always allowed; unknown is cross-region", () => {
    expect(residencyDecision({ tenantRegion: null, servedRegion: "uae", enforce: true }).kind).toBe(
      "allow",
    );
    expect(
      residencyDecision({ tenantRegion: "uae", servedRegion: "uae", enforce: true }).kind,
    ).toBe("allow");
    expect(
      residencyDecision({ tenantRegion: "unknown", servedRegion: "uae", enforce: false }),
    ).toEqual({
      kind: "log",
      code: "residency.cross_region",
      region: "unknown",
      servedRegion: "uae",
    });
    expect(
      residencyDecision({ tenantRegion: "ksa", servedRegion: "uae", enforce: true }).kind,
    ).toBe("refuse");
  });
});
