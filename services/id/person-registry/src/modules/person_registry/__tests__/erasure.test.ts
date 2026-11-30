import { fromPublicId, newPublicId, withGlobal } from "@academorix/db";
import type { MikroORM } from "@mikro-orm/postgresql";
import { beforeAll, describe, expect, it } from "vitest";

import type { TenantErasureRequestedV1 } from "../../../../../../platform/tenancy/src/infra/topics";
import { onTenantErasure } from "../listeners/erasure.listener";
import { getOrm } from "../../../database/orm";

/*
 * person-registry's tenant-erasure handler: `due` removes the erased academy's links (its home
 * persons, its link requests, its lookup log) — a person homed in ANOTHER academy is untouched.
 * `requested` / `cancelled` change nothing; a redelivery is a no-op.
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
  withGlobal(orm, (em) =>
    em.execute(
      `INSERT INTO persons (id, dob_hash, home_tenant_id, home_athlete_id, created_at)
       VALUES (?, 'test-hash', ?::uuid, ?::uuid, now()) ON CONFLICT DO NOTHING`,
      [
        `per_${newPublicId("event").slice(-12)}`,
        fromPublicId("tenant", tenantId),
        fromPublicId("athlete", newPublicId("athlete")),
      ],
    ),
  );

const count = async () =>
  withGlobal(orm, async (em) => {
    const rows = await em.execute<{ home_tenant_id: string; n: number }[]>(
      `SELECT home_tenant_id::text, count(*)::int AS n FROM persons GROUP BY home_tenant_id`,
    );
    return Object.fromEntries(rows.map((r) => [r.home_tenant_id, r.n]));
  });

beforeAll(async () => {
  orm = await getOrm();
  await seed(A);
  await seed(B);
});

describe("person-registry tenant erasure", () => {
  it("requested and cancelled delete nothing", async () => {
    await onTenantErasure(msg(A, "requested"));
    await onTenantErasure(msg(A, "cancelled"));
    expect((await count())[fromPublicId("tenant", A)]).toBe(1);
  });

  it("due removes this academy's links only, and a redelivery is a no-op", async () => {
    await onTenantErasure(msg(A, "due"));
    expect((await count())[fromPublicId("tenant", A)] ?? 0).toBe(0);
    await onTenantErasure(msg(A, "due"));
    expect((await count())[fromPublicId("tenant", B)]).toBe(1);
  });
});
