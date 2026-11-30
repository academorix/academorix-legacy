import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import type { MikroORM } from "@mikro-orm/postgresql";
import { beforeAll, describe, expect, it } from "vitest";

import type { TenantErasureRequestedV1 } from "../../../tenancy/src/infra/topics";
import { onTenantErasure } from "../modules/verification/listeners/erasure.listener";
import { getOrm } from "../database/orm";

/*
 * verification's tenant-erasure handler: `due` hard-deletes the academy's rows (and only
 * them) — the append-only reviews admit the erasure path; `requested` / `cancelled` change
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

const seed = (tenantId: string) =>
  withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute(
      `INSERT INTO verification_cases (id, tenant_id, subject_kind, purpose, root_path, policy_version, status, requested_by, created_at, updated_at)
       VALUES (?::uuid, ?::uuid, 'individual', 'staff_onboarding', 'root', 'v1', 'not_started', ?::uuid, now(), now())
       ON CONFLICT DO NOTHING`,
      [
        fromPublicId("verificationCase", newPublicId("verificationCase")),
        fromPublicId("tenant", tenantId),
        fromPublicId("user", newPublicId("user")),
      ],
    ),
  );

const count = async (tenantId: string) =>
  withTenant(orm, { tenantID: tenantId }, async (em) => {
    const [r] = await em.execute<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM verification_cases`,
    );
    return r!.n;
  });

beforeAll(async () => {
  orm = await getOrm();
  await seed(A);
  await seed(B);
});

describe("verification tenant erasure", () => {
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
