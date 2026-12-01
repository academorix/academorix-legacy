import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import type { MikroORM } from "@mikro-orm/postgresql";
import { beforeAll, describe, expect, it } from "vitest";

import type { TenantErasureRequestedV1 } from "../../../identity/tenancy/src/infra/topics";
import { onTenantErasure } from "../modules/webhooks/listeners/erasure.listener";
import { getOrm } from "../database/orm";

/*
 * webhooks' tenant-erasure handler: `due` hard-deletes the academy's rows (and only them);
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
  withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute(
      `INSERT INTO webhook_endpoints (id, tenant_id, url, events, status, secret_key_id, secret_blob, created_by, created_at, updated_at)
       VALUES (?::uuid, ?::uuid, 'https://example.com/hook', '{}', 'enabled', 'test-key', 'test-blob', ?::uuid, now(), now())
       ON CONFLICT DO NOTHING`,
      [
        fromPublicId("webhookEndpoint", newPublicId("webhookEndpoint")),
        fromPublicId("tenant", tenantId),
        fromPublicId("user", newPublicId("user")),
      ],
    ),
  );

const count = async (tenantId: string) =>
  withTenant(orm, { tenantID: tenantId }, async (em) => {
    const [r] = await em.execute<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM webhook_endpoints`,
    );
    return r!.n;
  });

beforeAll(async () => {
  orm = await getOrm();
  await seed(A);
  await seed(B);
});

describe("webhooks tenant erasure", () => {
  it("requested and cancelled delete nothing", async () => {
    await onTenantErasure(msg(A, "requested"));
    await onTenantErasure(msg(A, "cancelled"));
    expect(await count(A)).toBe(1);
  });

  it("due erases this academy only, and a redelivery is a no-op", async () => {
    await onTenantErasure(msg(A, "due"));
    expect(await count(A)).toBe(0);
    await onTenantErasure(msg(A, "due"));
    expect(await count(A)).toBe(0);
    expect(await count(B)).toBe(1);
  });
});
