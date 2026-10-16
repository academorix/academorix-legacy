import { newPublicId, uuidv7, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";

import { eraseTenant, purgeTenant } from "../../lib/tenant-erasure";
import { getOrm } from "./orm";
import { safetyErasurePlan } from "./tenant-erasure";

/*
 * Tenant erasure in safety (docs/policies/tenant-erasure.md): the read model and every other
 * row go; safeguarding cases are sealed until the later of "the child turns 25" and "7 years
 * after the case closed", keep the child's name and date of birth, and go at that date.
 */

const RETENTION = {
  financialYears: 10,
  safeguardingAge: 25,
  safeguardingYearsAfterClose: 7,
  auditYears: 3,
};

async function world(tenantId: string, dob: string, closedAt: Date | null) {
  const athleteId = uuidv7();
  const caseId = uuidv7();
  await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    await em.execute(`SELECT set_config('app.safeguarding', 'on', true)`);
    const tenant = (await em.execute<{ t: string }[]>(
      `SELECT NULLIF(current_setting('app.tenant_id', true), '') AS t`,
    ))[0]!.t;
    await em.execute(
      `INSERT INTO athletes (id, tenant_id, scope_path, first_name, last_name, date_of_birth, status, updated_at)
       VALUES (?, ?::uuid, 'root', 'Sara', 'Haddad', ?, 'active', now())`,
      [athleteId, tenant, dob],
    );
    await em.execute(
      `INSERT INTO safeguarding_cases (id, tenant_id, reference, athlete_id, category, severity, summary,
         raised_by, raised_by_name, raised_at, status, restricted_to, closed_at, version)
       VALUES (?, ?::uuid, ?, ?, 'neglect', 'high', 'special category text', ?, 'Coach', now(),
               ?, '{usr_x}', ?, 1)`,
      [caseId, tenant, `SG-${caseId.slice(0, 6)}`, athleteId, uuidv7(), closedAt ? "closed" : "open", closedAt],
    );
  });
  return { athleteId, caseId };
}

async function caseRow(tenantId: string, caseId: string) {
  return withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    await em.execute(`SELECT set_config('app.safeguarding', 'on', true)`);
    const rows = await em.execute<
      { sealed_until: Date | null; sealed_subject: Record<string, string> | null; restricted_to: string[] }[]
    >(`SELECT sealed_until, sealed_subject, restricted_to FROM safeguarding_cases WHERE id = ?`, [caseId]);
    const athletes = await em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM athletes`);
    return { c: rows[0] ?? null, athletes: athletes[0]!.n };
  });
}

describe("safety tenant erasure", () => {
  it("seals a case until the child turns 25 when that is later, and deletes the rest", async () => {
    const tenantId = newPublicId("tenant");
    const erasingAt = new Date("2026-11-20T00:00:00Z");
    const { caseId } = await world(tenantId, "2015-04-02", new Date("2026-01-10T00:00:00Z"));
    const r = await eraseTenant(safetyErasurePlan, tenantId, { erasingAt, retention: RETENTION });
    expect(r.retainedTables).toEqual([]);
    expect(r.keptTables).toEqual(["safeguarding_cases"]);
    const { c, athletes } = await caseRow(tenantId, caseId);
    expect(athletes).toBe(0);
    // 2015-04-02 + 25 y = 2040-04-02, later than 2026-01-10 + 7 y.
    expect(new Date(c!.sealed_until!).toISOString().slice(0, 10)).toBe("2040-04-02");
    expect(c!.sealed_subject).toMatchObject({ firstName: "Sara", dateOfBirth: "2015-04-02" });
    expect(c!.restricted_to).toEqual([]);
    expect(r.keptUntil?.slice(0, 10)).toBe("2040-04-02");

    // A purge before the date keeps it; after the date deletes it.
    const early = await purgeTenant(safetyErasurePlan, tenantId, { erasingAt, retention: RETENTION }, new Date("2039-01-01T00:00:00Z"));
    expect(early.deleted).toBe(0);
    const due = await purgeTenant(safetyErasurePlan, tenantId, { erasingAt, retention: RETENTION }, new Date("2040-04-03T00:00:00Z"));
    expect(due).toMatchObject({ deleted: 1, keptUntil: null });
  });

  it("counts 7 years from the erasure for a case still open on an adult", async () => {
    const tenantId = newPublicId("tenant");
    const erasingAt = new Date("2026-11-20T00:00:00Z");
    const { caseId } = await world(tenantId, "1990-01-01", null);
    await eraseTenant(safetyErasurePlan, tenantId, { erasingAt, retention: RETENTION });
    const { c } = await caseRow(tenantId, caseId);
    expect(new Date(c!.sealed_until!).toISOString().slice(0, 10)).toBe("2033-11-20");
  });
});
