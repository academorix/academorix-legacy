import { describe, expect, it } from "vitest";

import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { getOrm } from "../database/orm";

/** Global by design: ids only (tenants seen by the crons, payment-link token hashes, Stripe event ids, provider refs, the Connect OAuth return hop) and the public ECB rates. */
const GLOBAL = [
  "connect_oauth_returns",
  "fx_rates",
  "invoice_pay_links",
  "known_tenants",
  "provider_refs",
  "stripe_events",
];

describe("commerce migrations", () => {
  it("every tenant-owned table has RLS enabled + forced with a tenant policy", async () => {
    const s = await rlsState(await getOrm());
    for (const [t, st] of s) {
      if (GLOBAL.includes(t)) continue;
      expect({ ...st, table: t }).toMatchObject({
        table: t,
        enabled: true,
        forced: true,
        has_policy: true,
        has_tenant_id: true,
      });
    }
  });

  it("the global-by-design tables are exactly the known list", async () => {
    const s = await rlsState(await getOrm());
    expect(
      [...s.values()]
        .filter((t) => !t.enabled)
        .map((t) => t.table)
        .sort(),
    ).toEqual(GLOBAL);
  });

  it("entities and migrations agree", async () => {
    expect(await schemaDrift(await getOrm())).toBe("");
  });
});
