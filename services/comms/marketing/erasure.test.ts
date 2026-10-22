import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import type { MikroORM } from "@mikro-orm/postgresql";
import { beforeAll, describe, expect, it } from "vitest";

import type { TenantErasureRequestedV1 } from "../../platform/tenancy/events";
import { onTenantErasure } from "./erasure";
import { getOrm } from "./orm";

/*
 * marketing's tenant-erasure handler: `due` hard-deletes the academy's rows (and only them) —
 * the append-only consent ledger admits the erasure path; `requested` / `cancelled` change
 * nothing; a redelivery is a no-op.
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
  await withTenant(orm, { tenantID: tenantId }, async (em) => {
    await em.execute(
      `INSERT INTO consent_records (id, tenant_id, user_id, channel, value, source, text_version, actor_user_id, at)
       VALUES (?::uuid, ?::uuid, ?::uuid, 'email', 'opt_in', 'registration', 'v1', ?::uuid, now())`,
      [
        fromPublicId("marketingConsent", newPublicId("marketingConsent")),
        fromPublicId("tenant", tenantId),
        fromPublicId("user", newPublicId("user")),
        fromPublicId("user", newPublicId("user")),
      ],
    );
  });
};

const count = async (tenantId: string) =>
  withTenant(orm, { tenantID: tenantId }, async (em) => {
    const [r] = await em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM consent_records`);
    return r!.n;
  });

beforeAll(async () => {
  orm = await getOrm();
  await seed(A);
  await seed(B);
});

describe("marketing tenant erasure", () => {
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
