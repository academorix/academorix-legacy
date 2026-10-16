import { newPublicId, uuidv7, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";

import { eraseTenant, purgeTenant } from "../../lib/tenant-erasure";
import { getOrm } from "./orm";
import { commerceErasurePlan } from "./tenant-erasure";

/*
 * Tenant erasure in commerce (docs/policies/tenant-erasure.md): financial records stay for the
 * statutory period, anonymised — the payer and athlete leave the invoice, the ledger's person
 * accounts become stable pseudonyms that still balance — and go at the end of the period.
 */

const RETENTION = {
  financialYears: 10,
  safeguardingAge: 25,
  safeguardingYearsAfterClose: 7,
  auditYears: 3,
};

async function seed(tenantId: string) {
  const payer = uuidv7();
  const invoiceId = uuidv7();
  const txn = uuidv7();
  await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const tenant = (await em.execute<{ t: string }[]>(
      `SELECT NULLIF(current_setting('app.tenant_id', true), '') AS t`,
    ))[0]!.t;
    await em.execute(
      `INSERT INTO invoices (id, tenant_id, scope_id, scope_path, number, payer_user_id, athlete_id,
         status, currency, lines, subtotal_minor, discount_minor, tax_minor, total_minor, rate_bps,
         issued_on, due_on, created_at, updated_at, notes)
       VALUES (?, ?::uuid, ?, 'root', 'INV-1', ?, ?, 'paid', 'AED',
         '[{"description":"Term fee","athleteId":"ath_x","netMinor":10000}]'::jsonb,
         10000, 0, 500, 10500, 500, '2026-02-01', '2026-02-15', now(), now(), 'Paid by Sara''s dad')`,
      [invoiceId, tenant, uuidv7(), payer, uuidv7()],
    );
    await em.execute(
      `INSERT INTO ledger_transactions (id, tenant_id, kind, memo, at, currency, invoice_id, actor_user_id, idempotency_key)
       VALUES (?, ?::uuid, 'payment', 'Payment from Sara Haddad', now(), 'AED', ?, ?, ?)`,
      [txn, tenant, invoiceId, uuidv7(), `k-${txn}`],
    );
    await em.execute(
      `INSERT INTO ledger_entries (tenant_id, txn_id, account, amount_minor, currency)
       VALUES (?::uuid, ?, 'cash', 10500, 'AED'), (?::uuid, ?, ?, -10500, 'AED')`,
      [tenant, txn, tenant, txn, `receivable:usr_${payer.replace(/-/g, "")}`],
    );
  });
  return { invoiceId, txn };
}

describe("commerce tenant erasure", () => {
  it("anonymises and keeps financial records until the end of the statutory period", async () => {
    const tenantId = newPublicId("tenant");
    const { invoiceId, txn } = await seed(tenantId);
    const erasingAt = new Date("2026-11-20T00:00:00Z");
    const r = await eraseTenant(commerceErasurePlan, tenantId, { erasingAt, retention: RETENTION });
    expect(r.retainedTables).toEqual([]);
    expect(r.keptUntil).toBe("2036-12-31T23:59:59.000Z");
    expect(r.anonymised).toBeGreaterThan(0);

    const after = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => ({
      inv: (
        await em.execute<{ payer_user_id: string; athlete_id: string | null; notes: string | null; lines: { athleteId?: unknown }[] }[]>(
          `SELECT payer_user_id::text, athlete_id, notes, lines FROM invoices WHERE id = ?`,
          [invoiceId],
        )
      )[0]!,
      txn: (
        await em.execute<{ memo: string; actor_user_id: string | null }[]>(
          `SELECT memo, actor_user_id FROM ledger_transactions WHERE id = ?`,
          [txn],
        )
      )[0]!,
      accounts: (
        await em.execute<{ account: string; amount_minor: string }[]>(
          `SELECT account, amount_minor::text FROM ledger_entries WHERE txn_id = ? ORDER BY account`,
          [txn],
        )
      ).map((e) => e.account),
    }));
    expect(after.inv).toMatchObject({
      payer_user_id: "00000000-0000-0000-0000-000000000000",
      athlete_id: null,
      notes: null,
    });
    expect(after.inv.lines[0]!.athleteId).toBeNull();
    expect(after.txn).toEqual({ memo: "payment", actor_user_id: null });
    expect(after.accounts[0]).toBe("cash");
    expect(after.accounts[1]).toMatch(/^receivable:anon_[0-9a-f]{16}$/);

    // Redelivery changes nothing more; the purge at the end of the period deletes the rows.
    const again = await eraseTenant(commerceErasurePlan, tenantId, { erasingAt, retention: RETENTION });
    expect(again).toMatchObject({ anonymised: 0, deleted: 0 });
    const purge = await purgeTenant(commerceErasurePlan, tenantId, { erasingAt, retention: RETENTION });
    expect(purge.retainedTables).toEqual([]);
    expect(purge.deleted).toBe(4);
  });
});
