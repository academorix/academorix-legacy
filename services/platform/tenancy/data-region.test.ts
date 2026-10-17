import { describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { withGlobal } from "@academorix/db";
import { testSlug } from "../../lib/testing";
import { TenantRow } from "./entities";
import { getOrm } from "./orm";

/* Row 20.35: every academy records its data region; today that is the one 'primary' environment. */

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

describe("tenant data region", () => {
  it("defaults to primary and keeps an explicit primary", async () => {
    const a = await tenancy.provisionTenant(base("region-default"));
    expect(await regionOf(a.tenantId)).toBe("primary");
    const b = await tenancy.provisionTenant({ ...base("region-explicit"), dataRegion: "primary" });
    expect(await regionOf(b.tenantId)).toBe("primary");
  });

  it("refuses a region we do not run", async () => {
    await expect(
      tenancy.provisionTenant({ ...base("region-unknown"), dataRegion: "eu-west" as never }),
    ).rejects.toThrow();
  });
});
