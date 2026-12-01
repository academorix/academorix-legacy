import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import type { MikroORM } from "@mikro-orm/postgresql";
import { beforeAll, describe, expect, it } from "vitest";

import type { TenantErasureRequestedV1 } from "../../../../../../../platform/identity/tenancy/src/infra/topics";
import { onTenantErasure } from "../listeners/erasure.listener";
import { getOrm } from "../../../database/orm";

/*
 * planner's tenant-erasure handler: `due` hard-deletes the academy's plans and their options (and only them);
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

const fromId = fromPublicId;

const seed = (tenantId: string) =>
  withTenant(orm, { tenantID: tenantId }, async (em) => {
    const planId = newPublicId("venuePlan");
    await em.execute(
      `INSERT INTO plans (id, tenant_id, name, status, plot, assumptions, evidence, created_by, updated_by, created_at, updated_at, version)
       VALUES (?::uuid, ?::uuid, 'Plan', 'draft', '{"w":100,"d":60}', '{}', '{}', ?::uuid, ?::uuid, now(), now(), 1)`,
      [
        fromId("venuePlan", planId),
        fromId("tenant", tenantId),
        fromId("user", newPublicId("user")),
        fromId("user", newPublicId("user")),
      ],
    );
    await em.execute(
      `INSERT INTO plan_options (id, plan_id, tenant_id, key, label, spaces)
       VALUES (?::uuid, ?::uuid, ?::uuid, 'A', 'Option', '[]')`,
      [
        fromId("venuePlanOption", newPublicId("venuePlanOption")),
        fromId("venuePlan", planId),
        fromId("tenant", tenantId),
      ],
    );
  });

const count = async (tenantId: string, table: "plans" | "plan_options") =>
  withTenant(orm, { tenantID: tenantId }, async (em) => {
    const [r] = await em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM ${table}`);
    return r!.n;
  });

beforeAll(async () => {
  orm = await getOrm();
  await seed(A);
  await seed(B);
});

describe("planner tenant erasure", () => {
  it("requested and cancelled delete nothing", async () => {
    await onTenantErasure(msg(A, "requested"));
    await onTenantErasure(msg(A, "cancelled"));
    expect(await count(A, "plans")).toBe(1);
    expect(await count(A, "plan_options")).toBe(1);
  });

  it("due erases this academy only, and a redelivery is a no-op", async () => {
    await onTenantErasure(msg(A, "due"));
    expect(await count(A, "plans")).toBe(0);
    expect(await count(A, "plan_options")).toBe(0);
    await onTenantErasure(msg(A, "due"));
    expect(await count(A, "plans")).toBe(0);
    expect(await count(B, "plans")).toBe(1);
    expect(await count(B, "plan_options")).toBe(1);
  });
});
