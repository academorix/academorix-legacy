import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import type { MikroORM } from "@mikro-orm/postgresql";
import { beforeAll, describe, expect, it } from "vitest";

import type { TenantErasureRequestedV1 } from "../../../../../../../platform/identity/tenancy/src/infra/topics";
import { ANONYMISED_TABLES, onTenantErasure, RETAINED_TABLES } from "../listeners/erasure.listener";
import { getOrm } from "../../../database/orm";

/*
 * commerce's tenant-erasure handler: on `due`, statutory tables are ANONYMISED (personal fields
 * tombstoned, amounts kept), the ledger is RETAINED, and the operational tables are
 * hard-deleted — this academy only. `requested` / `cancelled` change nothing; a redelivery is a
 * no-op.
 */
const A = newPublicId("tenant");
const B = newPublicId("tenant");
let orm: MikroORM;
let invoiceA: string;

const msg = (tenantId: string, kind: TenantErasureRequestedV1["kind"]) => ({
  version: 1 as const,
  dedupeKey: `erasure:${tenantId}:test:${kind}`,
  tenantId,
  kind,
  source: "owner",
  eraseAfter: null,
  occurredAt: new Date().toISOString(),
});

const seed = async (tenantId: string) => {
  const payer = fromPublicId("user", newPublicId("user"));
  const invoiceId = fromPublicId("invoice", newPublicId("invoice"));
  await withTenant(orm, { tenantID: tenantId }, async (em) => {
    await em.execute(
      `INSERT INTO invoices (id, tenant_id, scope_id, scope_path, number, payer_user_id, status, currency, lines, subtotal_minor, discount_minor, tax_minor, total_minor, rate_bps, issued_on, due_on, created_at, updated_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, 'root', 'INV-1', ?::uuid, 'paid', 'BHD', '[]', 1000, 0, 100, 1100, 1000, '2026-01-01', '2026-01-15', now(), now())`,
      [
        invoiceId,
        fromPublicId("tenant", tenantId),
        fromPublicId("scope", newPublicId("scope")),
        payer,
      ],
    );
    await em.execute(
      `INSERT INTO payment_methods (id, tenant_id, user_id, provider, provider_ref, brand, is_default, autopay, added_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, 'stripe', 'pm_test', 'visa', true, false, now())`,
      [
        fromPublicId("paymentMethod", newPublicId("paymentMethod")),
        fromPublicId("tenant", tenantId),
        payer,
      ],
    );
    await em.execute(
      `INSERT INTO ledger_transactions (id, tenant_id, kind, memo, at, currency, idempotency_key)
       VALUES (?::uuid, ?::uuid, 'payment', 'Invoice payment', now(), 'BHD', ?)`,
      [
        fromPublicId("event", newPublicId("event")),
        fromPublicId("tenant", tenantId),
        `test-${newPublicId("event")}`,
      ],
    );
  });
  return invoiceId;
};

const state = async (tenantId: string) =>
  withTenant(orm, { tenantID: tenantId }, async (em) => {
    const one = async (t: string) => {
      const [r] = await em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM ${t}`);
      return r!.n;
    };
    const [inv] = await em.execute<{ payer_user_id: string | null; total_minor: number }[]>(
      `SELECT payer_user_id::text, total_minor::int AS total_minor FROM invoices`,
    );
    return {
      invoices: await one("invoices"),
      payment_methods: await one("payment_methods"),
      ledger_transactions: await one("ledger_transactions"),
      payer: inv?.payer_user_id ?? null,
      total: inv?.total_minor ?? null,
    };
  });

beforeAll(async () => {
  orm = await getOrm();
  invoiceA = await seed(A);
  await seed(B);
});

describe("commerce tenant erasure", () => {
  it("requested and cancelled change nothing", async () => {
    await onTenantErasure(msg(A, "requested"));
    await onTenantErasure(msg(A, "cancelled"));
    const s = await state(A);
    expect(s.invoices).toBe(1);
    expect(s.payment_methods).toBe(1);
    expect(s.payer).not.toBe("00000000-0000-0000-0000-000000000000");
  });

  it("due anonymises the statutory tables, deletes the operational ones, keeps the ledger", async () => {
    await onTenantErasure(msg(A, "due"));
    const s = await state(A);
    // The invoice stays (statutory), its personal link and amounts…
    expect(s.invoices).toBe(1);
    expect(s.payer).toBe("00000000-0000-0000-0000-000000000000");
    expect(s.total).toBe(1100);
    // …saved cards are gone, the ledger row is retained.
    expect(s.payment_methods).toBe(0);
    expect(s.ledger_transactions).toBe(1);
    // B is untouched.
    const sb = await state(B);
    expect(sb.invoices).toBe(1);
    expect(sb.payment_methods).toBe(1);
  });

  it("a redelivery is a no-op", async () => {
    await onTenantErasure(msg(A, "due"));
    const s = await state(A);
    expect(s.invoices).toBe(1);
    expect(s.payment_methods).toBe(0);
  });

  it("the policy lists cover the expected tables", () => {
    expect(RETAINED_TABLES).toContain("ledger_transactions");
    expect(RETAINED_TABLES).toContain("zatca_submissions");
    expect(Object.keys(ANONYMISED_TABLES)).toContain("invoices");
    expect(invoiceA).toBeTruthy();
  });
});
