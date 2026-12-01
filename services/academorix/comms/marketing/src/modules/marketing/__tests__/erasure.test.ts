import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import type { MikroORM } from "@mikro-orm/postgresql";
import { randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";

import type { TenantErasureRequestedV1 } from "../../../../../../../platform/identity/tenancy/src/infra/topics";
import { onTenantErasure } from "../listeners/erasure.listener";
import { getOrm } from "../../../database/orm";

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
  // A connect request an admin of each academy approved: global by design, but it names its academy.
  await withGlobal(orm, async (em) => {
    for (const t of [A, B])
      await em.execute(
        `INSERT INTO site_connect_requests (code_hash, poll_hash, platform, shop, state, expires_at,
           tenant_id, key_id, approved_by, decided_at)
         VALUES (?, ?, 'wordpress', 'https://shop.example', 'approved', now() + interval '1 hour',
           ?::uuid, 'wk_test', ?::uuid, now())`,
        [
          randomBytes(32).toString("hex"),
          randomBytes(32).toString("hex"),
          fromPublicId("tenant", t),
          fromPublicId("user", newPublicId("user")),
        ],
      );
    // The academy's due-schedule row (global by design too: an id and a time).
    for (const t of [A, B])
      await em.execute(
        `INSERT INTO site_schedule_due (tenant_id, run_at) VALUES (?::uuid, now() + interval '1 hour')`,
        [fromPublicId("tenant", t)],
      );
  });
});

const connectRequests = (tenantId: string) =>
  withGlobal(orm, async (em) => {
    const [r] = await em.execute<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM site_connect_requests WHERE tenant_id = ?::uuid`,
      [fromPublicId("tenant", tenantId)],
    );
    return r!.n;
  });

const dueRows = (tenantId: string) =>
  withGlobal(orm, async (em) => {
    const [r] = await em.execute<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM site_schedule_due WHERE tenant_id = ?::uuid`,
      [fromPublicId("tenant", tenantId)],
    );
    return r!.n;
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
    // The global connect requests of the academy go with it; the other academy's stay.
    expect(await connectRequests(A)).toBe(0);
    expect(await connectRequests(B)).toBe(1);
    // So does its due-schedule row.
    expect(await dueRows(A)).toBe(0);
    expect(await dueRows(B)).toBe(1);
  });
});
