import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import type { MikroORM } from "@mikro-orm/postgresql";
import { beforeAll, describe, expect, it } from "vitest";

import type { TenantErasureRequestedV1 } from "../../../../../../platform/tenancy/src/infra/topics";
import { onTenantErasure } from "../listeners/erasure.listener";
import { eraseMemberIn } from "../listeners/member-erasure.listener";
import { getOrm } from "../../../database/orm";

/*
 * mediaday's erasure: tenant `due` hard-deletes the academy's jobs and events (and only them);
 * account erasure clears the staff link and keeps the athlete's records; both are idempotent.
 */
const A = newPublicId("tenant");
const B = newPublicId("tenant");
const STAFF = newPublicId("user");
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

const seed = (tenantId: string, requestedBy: string) =>
  withTenant(orm, { tenantID: tenantId }, async (em) => {
    const job = newPublicId("mediadayPortrait");
    await em.execute(
      `INSERT INTO portrait_jobs (id, tenant_id, athlete_id, requested_by, status, method,
         reference_file_id, kit_file_ids, created_at, updated_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, 'queued', 'studio-v1', ?::uuid, ARRAY[?], now(), now())`,
      [
        fromPublicId("mediadayPortrait", job),
        fromPublicId("tenant", tenantId),
        fromPublicId("athlete", newPublicId("athlete")),
        fromPublicId("user", requestedBy),
        fromPublicId("file", newPublicId("file")),
        newPublicId("file"),
      ],
    );
    await em.execute(
      `INSERT INTO portrait_events (id, tenant_id, job_id, from_status, to_status, at, actor_id)
       VALUES (?::uuid, ?::uuid, ?::uuid, NULL, 'queued', now(), ?::uuid)`,
      [
        fromPublicId("mediadayPortraitEvent", newPublicId("mediadayPortraitEvent")),
        fromPublicId("tenant", tenantId),
        fromPublicId("mediadayPortrait", job),
        fromPublicId("user", requestedBy),
      ],
    );
  });

const count = (tenantId: string, table: string) =>
  withTenant(orm, { tenantID: tenantId }, async (em) => {
    const [r] = await em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM ${table}`);
    return r!.n;
  });

beforeAll(async () => {
  orm = await getOrm();
  await seed(A, STAFF);
  await seed(B, STAFF);
});

describe("mediaday account erasure", () => {
  it("clears the staff link and keeps the job, its event and the other academy's rows", async () => {
    const u = fromPublicId("user", STAFF);
    const first = await withTenant(orm, { tenantID: A }, (em) => eraseMemberIn(em, u));
    expect(first).toEqual({ jobsCleared: 1, eventsCleared: 1, setupCleared: 0 });
    expect(await count(A, "portrait_jobs")).toBe(1);
    const again = await withTenant(orm, { tenantID: A }, (em) => eraseMemberIn(em, u));
    expect(again).toEqual({ jobsCleared: 0, eventsCleared: 0, setupCleared: 0 });
    // B still names the person: this academy's call never touches it.
    const b = await withTenant(orm, { tenantID: B }, async (em) => {
      const [r] = await em.execute<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM portrait_jobs WHERE requested_by IS NOT NULL`,
      );
      return r!.n;
    });
    expect(b).toBe(1);
  });
});

describe("mediaday tenant erasure", () => {
  it("requested and cancelled delete nothing", async () => {
    await onTenantErasure(msg(A, "requested"));
    await onTenantErasure(msg(A, "cancelled"));
    expect(await count(A, "portrait_jobs")).toBe(1);
  });

  it("due erases this academy only, and a redelivery is a no-op", async () => {
    await onTenantErasure(msg(A, "due"));
    expect(await count(A, "portrait_jobs")).toBe(0);
    expect(await count(A, "portrait_events")).toBe(0);
    await onTenantErasure(msg(A, "due"));
    expect(await count(A, "portrait_jobs")).toBe(0);
    expect(await count(B, "portrait_jobs")).toBe(1);
  });
});
