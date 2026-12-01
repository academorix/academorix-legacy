import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import type { MikroORM } from "@mikro-orm/postgresql";
import { beforeAll, describe, expect, it } from "vitest";

import type { TenantErasureRequestedV1 } from "../../../../../../../platform/identity/tenancy/src/infra/topics";
import { onTenantErasure } from "../listeners/erasure.listener";
import { getOrm } from "../../../database/orm";

/*
 * people's tenant-erasure handler: `due` hard-deletes the academy's rows (and only them),
 * including the append-only histories (their triggers admit the erasure path) and its rows in
 * the global sweep schedule; `requested` / `cancelled` change nothing; a redelivery is a no-op;
 * outside the erasure path the history stays append-only.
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

const seed = async (tenantId: string) => {
  const uuid = fromPublicId("tenant", tenantId);
  await withTenant(orm, { tenantID: tenantId }, async (em) => {
    await em.execute(
      `INSERT INTO guardians (tenant_id, user_id, first_name, last_name, email, created_at, updated_at)
       VALUES (?::uuid, ?::uuid, 'Test', 'Guardian', 'g@example.com', now(), now())
       ON CONFLICT DO NOTHING`,
      [uuid, fromPublicId("user", newPublicId("user"))],
    );
    await em.execute(
      `INSERT INTO athlete_status_changes
         (id, tenant_id, athlete_id, from_status, to_status, action, reason, at, by_name)
       VALUES (gen_random_uuid(), ?::uuid, gen_random_uuid(), 'active', 'archived', 'archive',
               'left', now(), 'Test Owner')`,
      [uuid],
    );
  });
  await withGlobal(orm, (em) =>
    em.execute(`INSERT INTO sweep_schedule (tenant_id, due_at) VALUES (?::uuid, now())`, [uuid]),
  );
};

const counts = async (tenantId: string) => {
  const uuid = fromPublicId("tenant", tenantId);
  const tenant = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const [r] = await em.execute<{ guardians: number; history: number }[]>(
      `SELECT (SELECT count(*)::int FROM guardians) AS guardians,
              (SELECT count(*)::int FROM athlete_status_changes) AS history`,
    );
    return r!;
  });
  const [sweep] = await withGlobal(orm, (em) =>
    em.execute<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM sweep_schedule WHERE tenant_id = ?::uuid`,
      [uuid],
    ),
  );
  return { guardians: tenant.guardians, history: tenant.history, sweep: sweep!.n };
};

beforeAll(async () => {
  orm = await getOrm();
  await seed(A);
  await seed(B);
});

describe("people tenant erasure", () => {
  it("requested and cancelled delete nothing", async () => {
    await onTenantErasure(msg(A, "requested"));
    await onTenantErasure(msg(A, "cancelled"));
    expect(await counts(A)).toEqual({ guardians: 1, history: 1, sweep: 1 });
  });

  it("due erases this academy only (history and global rows too); redelivery is a no-op", async () => {
    await onTenantErasure(msg(A, "due"));
    expect(await counts(A)).toEqual({ guardians: 0, history: 0, sweep: 0 });
    await onTenantErasure(msg(A, "due"));
    expect(await counts(A)).toEqual({ guardians: 0, history: 0, sweep: 0 });
    expect(await counts(B)).toEqual({ guardians: 1, history: 1, sweep: 1 });
  });

  it("history stays append-only outside the erasure path", async () => {
    await expect(
      withTenant(orm, { tenantID: B }, (em) => em.execute(`DELETE FROM athlete_status_changes`)),
    ).rejects.toThrow(/append-only/);
  });
});
