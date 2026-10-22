import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";

import type { TenantErasureRequestedV1 } from "../../platform/tenancy/events";
import { onTenantErasure } from "./erasure";
import { getOrm } from "./orm";

/*
 * people's tenant-erasure handler (services/lib/tenant-erasure.ts): `due` hard-deletes the
 * academy's rows, including the append-only histories (only through this path) and its rows in
 * the global sweep schedule; `requested` / `cancelled` change nothing; another academy is
 * untouched; a redelivery is a no-op.
 */

const A = newPublicId("tenant");
const B = newPublicId("tenant");

const msg = (tenantId: string, kind: TenantErasureRequestedV1["kind"]) => ({
  version: 1 as const,
  dedupeKey: `erasure:${tenantId}:test:${kind}`,
  tenantId,
  kind,
  source: "owner",
  eraseAfter: null,
  occurredAt: new Date().toISOString(),
});

async function seed(tenantId: string) {
  const uuid = fromPublicId("tenant", tenantId);
  await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute(
      `INSERT INTO athlete_status_changes
         (id, tenant_id, athlete_id, from_status, to_status, action, reason, at, by_name)
       VALUES (gen_random_uuid(), ?::uuid, gen_random_uuid(), 'active', 'archived', 'archive',
               'left', now(), 'Test Owner')`,
      [uuid],
    ),
  );
  await withGlobal(await getOrm(), (em) =>
    em.execute(`INSERT INTO sweep_schedule (tenant_id, due_at) VALUES (?::uuid, now())`, [uuid]),
  );
}

async function counts(tenantId: string) {
  const uuid = fromPublicId("tenant", tenantId);
  const [history] = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM athlete_status_changes`),
  );
  const [sweep] = await withGlobal(await getOrm(), (em) =>
    em.execute<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM sweep_schedule WHERE tenant_id = ?::uuid`,
      [uuid],
    ),
  );
  return { history: history!.n, sweep: sweep!.n };
}

beforeAll(async () => {
  await seed(A);
  await seed(B);
});

describe("people tenant erasure", () => {
  it("requested and cancelled delete nothing", async () => {
    await onTenantErasure(msg(A, "requested"));
    await onTenantErasure(msg(A, "cancelled"));
    expect(await counts(A)).toEqual({ history: 1, sweep: 1 });
  });

  it("due erases that academy only, history included, and redelivery is a no-op", async () => {
    await onTenantErasure(msg(A, "due"));
    expect(await counts(A)).toEqual({ history: 0, sweep: 0 });
    await onTenantErasure(msg(A, "due"));
    expect(await counts(A)).toEqual({ history: 0, sweep: 0 });
    expect(await counts(B)).toEqual({ history: 1, sweep: 1 });
  });

  it("history stays append-only outside the erasure path", async () => {
    await expect(
      withTenant(await getOrm(), { tenantID: B }, (em) =>
        em.execute(`DELETE FROM athlete_status_changes`),
      ),
    ).rejects.toThrow(/append-only/);
  });
});
