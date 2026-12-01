import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import type { MikroORM } from "@mikro-orm/postgresql";
import { beforeAll, describe, expect, it } from "vitest";

import type { TenantErasureRequestedV1 } from "../../../../../../../platform/identity/tenancy/src/infra/topics";
import { onTenantErasure } from "../listeners/erasure.listener";
import { getOrm } from "../../../database/orm";

/*
 * finance's tenant-erasure handler: on `due`, statutory payroll / expense records are
 * ANONYMISED (bank details + personal refs cleared, amounts kept) and the operational rest is
 * hard-deleted — this academy only. `requested` / `cancelled` change nothing; a redelivery is a
 * no-op.
 */
const A = newPublicId("tenant");
const B = newPublicId("tenant");
let orm: MikroORM;

const msg = (tenantId: string, kind: TenantErasureRequestedV1["kind"]) => ({
  version: 1 as const,
  dedupeKey: `erasure:${tenantId}:test:${kind}`,
  tenantId,
  kind,
  source: "owner",
  eraseAfter: null,
  occurredAt: new Date().toISOString(),
});

const seed = (tenantId: string) =>
  withTenant(orm, { tenantID: tenantId }, async (em) => {
    await em.execute(
      `INSERT INTO pay_profiles (id, tenant_id, scope_id, scope_path, staff_id, display_name, currency, starts_on, salary_monthly_minor, allowances, per_session_minor, assistant_rate_bps, commission_bps, bank, active, updated_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, 'root', ?::uuid, 'Test Coach', 'BHD', '2026-01-01', 100000, '[]', 0, 0, 0, '{"iban":"BH67BMAG00001299123456","accountName":"Test Coach"}', true, now())`,
      [
        fromPublicId("payProfile", newPublicId("payProfile")),
        fromPublicId("tenant", tenantId),
        fromPublicId("scope", newPublicId("scope")),
        fromPublicId("staff", newPublicId("staff")),
      ],
    );
    await em.execute(
      `INSERT INTO expense_categories (id, tenant_id, code, name, vat_reclaimable, archived)
       VALUES (?::uuid, ?::uuid, 'TRAVEL', 'Travel', true, false)`,
      [
        fromPublicId("expenseCategory", newPublicId("expenseCategory")),
        fromPublicId("tenant", tenantId),
      ],
    );
  });

const state = async (tenantId: string) =>
  withTenant(orm, { tenantID: tenantId }, async (em) => {
    const [pp] = await em.execute<{ bank: unknown; display_name: string; salary: number }[]>(
      `SELECT bank, display_name, salary_monthly_minor::int AS salary FROM pay_profiles`,
    );
    const [c] = await em.execute<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM expense_categories`,
    );
    return {
      profiles: pp ? 1 : 0,
      bank: pp ? pp.bank : "gone",
      name: pp?.display_name ?? null,
      salary: pp?.salary ?? null,
      categories: c!.n,
    };
  });

beforeAll(async () => {
  orm = await getOrm();
  await seed(A);
  await seed(B);
});

describe("finance tenant erasure", () => {
  it("requested and cancelled change nothing", async () => {
    await onTenantErasure(msg(A, "requested"));
    await onTenantErasure(msg(A, "cancelled"));
    const s = await state(A);
    expect(s.profiles).toBe(1);
    expect(s.bank).not.toBeNull();
  });

  it("due anonymises pay profiles, deletes operational tables, keeps amounts", async () => {
    await onTenantErasure(msg(A, "due"));
    const s = await state(A);
    expect(s.profiles).toBe(1);
    expect(s.bank).toBeNull();
    expect(s.name).toBe("Former staff member");
    expect(s.salary).toBe(100000);
    expect(s.categories).toBe(0);
    const sb = await state(B);
    expect(sb.profiles).toBe(1);
    expect(sb.categories).toBe(1);
  });

  it("a redelivery is a no-op", async () => {
    await onTenantErasure(msg(A, "due"));
    const s = await state(A);
    expect(s.profiles).toBe(1);
    expect(s.categories).toBe(0);
  });
});
