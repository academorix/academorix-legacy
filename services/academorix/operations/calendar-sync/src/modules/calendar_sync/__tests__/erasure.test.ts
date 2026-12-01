import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import type { MikroORM } from "@mikro-orm/postgresql";
import { beforeAll, describe, expect, it } from "vitest";

import type { TenantErasureRequestedV1 } from "../../../../../../../platform/identity/tenancy/src/infra/topics";
import { onTenantErasure } from "../listeners/erasure.listener";
import { getOrm } from "../../../database/orm";

/*
 * calendar-sync's tenant-erasure handler: `due` hard-deletes the academy's rows (and only
 * them); `requested` / `cancelled` change nothing; a redelivery is a no-op.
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
  const connection = fromPublicId("calendarLink", newPublicId("calendarLink"));
  await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute(
      `INSERT INTO calendar_connections (id, tenant_id, user_id, provider, status, push_enabled, free_busy_enabled, created_at, updated_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, 'google', 'pending', false, false, now(), now())
       ON CONFLICT DO NOTHING`,
      [connection, uuid, fromPublicId("user", newPublicId("user"))],
    ),
  );
  // Global push-channel routing row: must go with the academy.
  await withGlobal(orm, (em) =>
    em.execute(
      `INSERT INTO calendar_channels (channel_id, provider, tenant_id, connection_id, token_hash, expires_at)
       VALUES (?, 'google', ?::uuid, ?::uuid, 'h', now() + interval '1 day')`,
      [`ch-${tenantId}`, uuid, connection],
    ),
  );
};

const count = async (tenantId: string) => {
  const connections = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const [r] = await em.execute<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM calendar_connections`,
    );
    return r!.n;
  });
  const [channels] = await withGlobal(orm, (em) =>
    em.execute<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM calendar_channels WHERE tenant_id = ?::uuid`,
      [fromPublicId("tenant", tenantId)],
    ),
  );
  return connections + channels!.n;
};

beforeAll(async () => {
  orm = await getOrm();
  await seed(A);
  await seed(B);
});

describe("calendar-sync tenant erasure", () => {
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
