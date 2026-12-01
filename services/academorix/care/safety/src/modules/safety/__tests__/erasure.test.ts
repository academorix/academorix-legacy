import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import type { MikroORM } from "@mikro-orm/postgresql";
import { beforeAll, describe, expect, it } from "vitest";

import type { TenantErasureRequestedV1 } from "../../../../../../../platform/identity/tenancy/src/infra/topics";
import { onTenantErasure } from "../listeners/erasure.listener";
import { getOrm } from "../../../database/orm";

/*
 * safety's tenant-erasure handler: `due` hard-deletes the operational / personal tables (and
 * only this academy's); `safeguarding_cases` stays SEALED (its own retention: the child turns
 * 25 or 7 years after the case closes). `requested` / `cancelled` change nothing; a redelivery
 * is a no-op.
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
      `INSERT INTO directory (tenant_id, user_id, name, kind, updated_at)
       VALUES (?::uuid, ?::uuid, 'Test Person', 'staff', now()) ON CONFLICT DO NOTHING`,
      [fromPublicId("tenant", tenantId), fromPublicId("user", newPublicId("user"))],
    );
    // A sealed safeguarding case: it must survive the academy's erasure.
    await em.execute(`SELECT set_config('app.safeguarding', 'on', true)`);
    await em.execute(
      `INSERT INTO safeguarding_cases (id, tenant_id, reference, athlete_id, category, severity, summary, raised_by, raised_by_name, raised_at, status, version)
       VALUES (?::uuid, ?::uuid, 'SG-2026-001', ?::uuid, 'welfare', 'low', 'Test', ?::uuid, 'Test Raiser', now(), 'open', 1)
       ON CONFLICT DO NOTHING`,
      [
        fromPublicId("safeguardingCase", newPublicId("safeguardingCase")),
        fromPublicId("tenant", tenantId),
        fromPublicId("athlete", newPublicId("athlete")),
        fromPublicId("user", newPublicId("user")),
      ],
    );
  });

const count = async (tenantId: string) =>
  withTenant(orm, { tenantID: tenantId }, async (em) => {
    const [d] = await em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM directory`);
    await em.execute(`SELECT set_config('app.safeguarding', 'on', true)`);
    const [s] = await em.execute<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM safeguarding_cases`,
    );
    return { directory: d!.n, cases: s!.n };
  });

beforeAll(async () => {
  orm = await getOrm();
  await seed(A);
  await seed(B);
});

describe("safety tenant erasure", () => {
  it("requested and cancelled delete nothing", async () => {
    await onTenantErasure(msg(A, "requested"));
    await onTenantErasure(msg(A, "cancelled"));
    expect(await count(A)).toEqual({ directory: 1, cases: 1 });
  });

  it("due erases the operational tables but keeps safeguarding cases sealed", async () => {
    await onTenantErasure(msg(A, "due"));
    expect(await count(A)).toEqual({ directory: 0, cases: 1 });
    await onTenantErasure(msg(A, "due"));
    expect(await count(A)).toEqual({ directory: 0, cases: 1 });
    expect(await count(B)).toEqual({ directory: 1, cases: 1 });
  });
});
