import { readFileSync } from "node:fs";
import { join } from "node:path";

import { DATA_REGION_IDS, DATA_REGION_REGISTRY, type DataRegion } from "@academorix/domain";
import { describe, expect, it } from "vitest";
import { identity, tenancy } from "~encore/clients";

import { withGlobal } from "@academorix/db";
import { currentRegion } from "../../../../../../lib/env-config";
import { authAs, idem, testSlug } from "../../../../../../lib/testing";
import { TenantRow } from "../../../database/entities/entities";
import { DATA_REGIONS, dataRegionProblem } from "../actions/internal";
import { getOrm } from "../../../database/orm";

/*
 * Row 20.35 / ADR 0046 Phase 0: every academy records its home data region, a registry id. This
 * cell serves the UAE (the only live region); a cell never stores another region's academy.
 */

const base = (label: string) => ({
  accountId: null,
  accountName: `Region ${label}`,
  slug: testSlug(label),
  name: `Region ${label}`,
  businessType: "academy",
  brandColor: "#123456",
  reportingCurrency: "AED",
  sports: [],
  flags: {},
  scopeConfig: { enabled: ["academy", "branch", "team"] },
});

async function regionOf(tenantId: string) {
  const row = await withGlobal(await getOrm(), (em) =>
    em.findOneOrFail(TenantRow, { id: tenantId as never }),
  );
  return row.dataRegion;
}

const codeOf = (e: unknown) =>
  ((e as { details?: { fields?: { field: string; message: string }[] } }).details?.fields ?? [])
    .map((f) => f.message)
    .join(",");

describe("tenant data region", () => {
  it("this cell serves the UAE", () => {
    expect(currentRegion().id).toBe("uae");
  });

  it("defaults to the cell's region and keeps an explicit uae", async () => {
    const a = await tenancy.provisionTenant(base("region-default"));
    expect(await regionOf(a.tenantId)).toBe("uae");
    const b = await tenancy.provisionTenant({ ...base("region-explicit"), dataRegion: "uae" });
    expect(await regionOf(b.tenantId)).toBe("uae");
  });

  it("refuses a region this cell does not serve, and an id the registry does not hold", async () => {
    const ksa = await tenancy
      .provisionTenant({ ...base("region-ksa"), dataRegion: "ksa" })
      .catch((e: unknown) => e);
    expect(codeOf(ksa)).toContain("tenancy_data_region_not_served");
    // An id outside the registry never reaches the handler: the wire type is the registry's
    // ids, so Encore refuses the request. The retired placeholder `primary` goes the same way.
    for (const id of ["eu-west", "primary"])
      await expect(
        tenancy.provisionTenant({ ...base(`region-${id}`), dataRegion: id as never }),
      ).rejects.toThrow();
  });

  it("the column's CHECK refuses anything outside the registry (and the legacy 'primary')", async () => {
    const a = await tenancy.provisionTenant(base("region-check"));
    await expect(
      withGlobal(await getOrm(), (em) =>
        em.nativeUpdate(TenantRow, { id: a.tenantId as never }, { dataRegion: "eu-west" as never }),
      ),
    ).rejects.toThrow();
    // 'primary' stays allowed by the CHECK for one release (deploy window, see migration 43); the
    // service never writes it, and the wire type refuses it (test above).
    await expect(
      withGlobal(await getOrm(), (em) =>
        em.nativeUpdate(TenantRow, { id: a.tenantId as never }, { dataRegion: "primary" as never }),
      ),
    ).resolves.toBeDefined();
    await withGlobal(await getOrm(), (em) =>
      em.nativeUpdate(TenantRow, { id: a.tenantId as never }, { dataRegion: "uae" }),
    );
  });
});

describe("migration 43 and the registry", () => {
  it("allows exactly the registry's ids, plus 'primary' for one release", () => {
    const sql = readFileSync(
      join(__dirname, "../../../database/migrations/43_tenant_region_ids.up.sql"),
      "utf8",
    ).replace(/--.*$/gm, "");
    const allowed = /CHECK \(data_region IN \(([^)]*)\)\)/.exec(sql)?.[1] ?? "";
    // 'primary' is the previous release's value; it leaves the CHECK in the next release.
    expect(allowed.split(",").map((v) => v.trim().replace(/'/g, ""))).toEqual([
      ...DATA_REGION_IDS,
      "primary",
    ]);
    expect(DATA_REGIONS).toEqual(DATA_REGION_IDS);
  });
});

describe("dataRegionProblem with two regions (ADR 0046)", () => {
  const uae = DATA_REGION_REGISTRY.find((r) => r.id === "uae")!;
  const ksaLive: DataRegion = {
    ...DATA_REGION_REGISTRY.find((r) => r.id === "ksa")!,
    status: "live",
    cloudRegion: "me-south-1",
    environments: [{ name: "prod-ksa", stage: "production", role: "primary" }],
  };
  const lookup = (id: string) => [uae, ksaLive].find((r) => r.id === id);

  it("a cell accepts only its own live region", () => {
    expect(dataRegionProblem("uae", uae, lookup)).toBeNull();
    expect(dataRegionProblem("ksa", ksaLive, lookup)).toBeNull();
    // Each cell refuses the other's academy, even though both are live.
    expect(dataRegionProblem("ksa", uae, lookup)).toBe("not_served");
    expect(dataRegionProblem("uae", ksaLive, lookup)).toBe("not_served");
    expect(dataRegionProblem("eu", uae, lookup)).toBe("unknown");
  });

  it("a coming-soon region is never served, even by a cell claiming it", () => {
    const ksaSoon = DATA_REGION_REGISTRY.find((r) => r.id === "ksa")!;
    expect(dataRegionProblem("ksa", ksaSoon)).toBe("not_served");
  });
});

describe("sign-up and the data region", () => {
  async function founder(label: string) {
    const email = `${testSlug(label)}@example.test`;
    const u = await identity.createUser({
      email,
      name: "Region Founder",
      password: null,
      givenName: "Region",
      familyName: "Founder",
    });
    return authAs({ tenantID: null, userID: u.userId, name: "Region Founder" });
  }
  const input = (slug: string, over: Record<string, unknown> = {}) => ({
    idempotencyKey: idem(),
    name: "Region Academy",
    sports: ["football"],
    country: "AE",
    language: "en",
    slug,
    ...over,
  });

  it("GET /signup/data-regions: the cell's region, picker off by default", async () => {
    const auth = await founder("dr-read");
    expect(await tenancy.signupDataRegions({ authData: auth })).toEqual({
      cellRegion: "uae",
      pickerEnabled: false,
    });
  });

  it("creates the academy in the cell's region, with or without an explicit uae", async () => {
    const auth = await founder("dr-create");
    const a = await tenancy.createAcademy(input(`dr-a-${testSlug("x")}`), { authData: auth });
    expect(await regionOf(a.tenantId)).toBe("uae");
    const auth2 = await founder("dr-create2");
    const b = await tenancy.createAcademy(input(`dr-b-${testSlug("x")}`, { dataRegion: "uae" }), {
      authData: auth2,
    });
    expect(await regionOf(b.tenantId)).toBe("uae");
  });

  it("refuses a coming-soon region with a coded error and creates nothing", async () => {
    const auth = await founder("dr-ksa");
    const slug = `dr-k-${testSlug("x")}`;
    const e = await tenancy
      .createAcademy(input(slug, { dataRegion: "ksa" }), { authData: auth })
      .catch((x: unknown) => x);
    expect(codeOf(e)).toContain("tenancy_data_region_not_served");
    expect(codeOf(e)).toContain("not_served");
    expect((await tenancy.workspaceSlugAvailability({ slug })).available).toBe(true);
  });
});
