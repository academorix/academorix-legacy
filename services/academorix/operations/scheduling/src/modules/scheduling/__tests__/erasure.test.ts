import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import type { MikroORM } from "@mikro-orm/postgresql";
import { beforeAll, describe, expect, it } from "vitest";

import type { TenantErasureRequestedV1 } from "../../../../../../../platform/identity/tenancy/src/infra/topics";
import { onTenantErasure } from "../listeners/erasure.listener";
import { getOrm } from "../../../database/orm";

/*
 * scheduling's tenant-erasure handler: `due` hard-deletes the academy's rows (and only them);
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

const seed = async (tenantId: string) => {
  const uuid = fromPublicId("tenant", tenantId);
  await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute(
      `INSERT INTO calendar_settings (tenant_id, time_zone, version, updated_at)
       VALUES (?::uuid, 'Asia/Bahrain', 1, now()) ON CONFLICT DO NOTHING`,
      [uuid],
    ),
  );
  // Global feed-token routing row: must go with the academy so no feed URL outlives it.
  await withGlobal(orm, (em) =>
    em.execute(
      `INSERT INTO feed_tokens (feed_id, tenant_id, token_hash) VALUES (gen_random_uuid(), ?::uuid, 'h')`,
      [uuid],
    ),
  );
};

const count = async (tenantId: string) => {
  const settings = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const [r] = await em.execute<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM calendar_settings`,
    );
    return r!.n;
  });
  const [tokens] = await withGlobal(orm, (em) =>
    em.execute<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM feed_tokens WHERE tenant_id = ?::uuid`,
      [fromPublicId("tenant", tenantId)],
    ),
  );
  return settings + tokens!.n;
};

beforeAll(async () => {
  orm = await getOrm();
  await seed(A);
  await seed(B);
});

describe("scheduling tenant erasure", () => {
  it("requested and cancelled delete nothing", async () => {
    await onTenantErasure(msg(A, "requested"));
    await onTenantErasure(msg(A, "cancelled"));
    expect(await count(A)).toBe(2);
  });

  it("due erases this academy only, and a redelivery is a no-op", async () => {
    await onTenantErasure(msg(A, "due"));
    expect(await count(A)).toBe(0);
    await onTenantErasure(msg(A, "due"));
    expect(await count(A)).toBe(0);
    expect(await count(B)).toBe(2);
  });
});
