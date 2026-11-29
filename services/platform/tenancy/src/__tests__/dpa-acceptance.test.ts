import { readFileSync } from "node:fs";
import { join } from "node:path";

import { DPA_VERSION, DPA_VERSION_PRE_RECORD } from "@academorix/domain";
import { withGlobal } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { testSlug } from "../../../../lib/testing";
import { TenantRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";

/*
 * drafts-findings-5, finding 2: the academy record keeps the data processing agreement it accepted,
 * when and by whom (migration 65). Sign-up writes it (signup.test.ts checks the founder's record);
 * `provisionTenant` writes it in the same insert; academies that existed before get
 * "v1.0 (pre-record)" with no time or person.
 */

const base = (label: string) => ({
  accountId: null,
  accountName: `DPA ${label}`,
  slug: testSlug(label),
  name: `DPA ${label}`,
  businessType: "academy",
  brandColor: "#123456",
  reportingCurrency: "AED",
  sports: [],
  flags: {},
  scopeConfig: { enabled: ["academy", "branch", "team"] },
});

const rowOf = async (tenantId: string) =>
  withGlobal(await getOrm(), (em) => em.findOneOrFail(TenantRow, { id: tenantId as never }));

/** Migration 65's backfill: its UPDATE statements, comments removed. */
const backfill = readFileSync(
  join(__dirname, "../database/migrations/65_dpa_acceptance.up.sql"),
  "utf8",
)
  .replace(/--.*$/gm, "")
  .split(";")
  .map((s) => s.trim())
  .filter((s) => /^UPDATE\b/i.test(s));

describe("DPA acceptance on the academy record (provisionTenant)", () => {
  it("records the version, the time and who accepted it, in the same insert", async () => {
    const before = Date.now();
    const t = await tenancy.provisionTenant({
      ...base("dpa-accepted"),
      dpaAcceptance: { version: DPA_VERSION, acceptedBy: "usr_dpafounder" },
    });
    const row = await rowOf(t.tenantId);
    expect(row).toMatchObject({ dpaVersionAccepted: DPA_VERSION, dpaAcceptedBy: "usr_dpafounder" });
    expect(row.dpaAcceptedAt?.getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect(row.dpaAcceptedAt?.getTime()).toBeLessThanOrEqual(Date.now() + 1000);
  });

  it("an academy we provision without an acceptance records none", async () => {
    const t = await tenancy.provisionTenant(base("dpa-none"));
    expect(await rowOf(t.tenantId)).toMatchObject({
      dpaVersionAccepted: null,
      dpaAcceptedAt: null,
      dpaAcceptedBy: null,
    });
  });
});

describe("migration 65: the backfill", () => {
  it("is one UPDATE that writes the pre-record version the domain names", () => {
    expect(backfill).toHaveLength(1);
    expect(backfill[0]).toContain(`'${DPA_VERSION_PRE_RECORD}'`);
    expect(DPA_VERSION_PRE_RECORD).toBe("v1.0 (pre-record)");
  });

  it("marks an academy without a record 'v1.0 (pre-record)', no time or person; a recorded one stays", async () => {
    const none = await tenancy.provisionTenant(base("dpa-backfill-none"));
    const recorded = await tenancy.provisionTenant({
      ...base("dpa-backfill-recorded"),
      dpaAcceptance: { version: DPA_VERSION, acceptedBy: "usr_dpakept" },
    });
    const kept = await rowOf(recorded.tenantId);
    // Run the backfill in a transaction that is rolled back, so other suites keep their rows.
    const ROLLBACK = new Error("rollback the backfill");
    await expect(
      withGlobal(await getOrm(), async (em) => {
        // Twice: the second run changes nothing (the migration is idempotent).
        for (let run = 0; run < 2; run++) {
          for (const sql of backfill) await em.execute(sql);
          em.clear();
          const rows = await em.find(TenantRow, {
            id: { $in: [none.tenantId, recorded.tenantId] as never[] },
          });
          const byId = new Map(rows.map((r) => [r.id as string, r]));
          expect(byId.get(none.tenantId)).toMatchObject({
            dpaVersionAccepted: "v1.0 (pre-record)",
            dpaAcceptedAt: null,
            dpaAcceptedBy: null,
          });
          expect(byId.get(recorded.tenantId)).toMatchObject({
            dpaVersionAccepted: DPA_VERSION,
            dpaAcceptedBy: "usr_dpakept",
          });
          expect(byId.get(recorded.tenantId)?.dpaAcceptedAt?.getTime()).toBe(
            kept.dpaAcceptedAt?.getTime(),
          );
        }
        throw ROLLBACK;
      }),
    ).rejects.toBe(ROLLBACK);
    expect((await rowOf(none.tenantId)).dpaVersionAccepted).toBeNull();
  });
});
