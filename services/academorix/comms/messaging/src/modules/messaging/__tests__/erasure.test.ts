import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import type { MikroORM } from "@mikro-orm/postgresql";
import { beforeAll, describe, expect, it } from "vitest";

import type { TenantErasureRequestedV1 } from "../../../../../../../platform/identity/tenancy/src/infra/topics";
import { onTenantErasure } from "../listeners/erasure.listener";
import { getOrm } from "../../../database/orm";

/*
 * messaging's tenant-erasure handler: `due` hard-deletes the academy's rows (and only them) —
 * the messages guard admits the erasure path whatever `retain_until` says; `requested` /
 * `cancelled` change nothing; a redelivery is a no-op.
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
  const threadId = fromPublicId("thread", newPublicId("thread"));
  await withTenant(orm, { tenantID: tenantId }, async (em) => {
    await em.execute(
      `INSERT INTO threads (id, tenant_id, kind, subject, replies_allowed, involves_minor, created_by, created_at, last_message_at, retain_until)
       VALUES (?::uuid, ?::uuid, 'direct', 'Test', true, false, ?::uuid, now(), now(), now() + interval '7 years')
       ON CONFLICT DO NOTHING`,
      [threadId, fromPublicId("tenant", tenantId), fromPublicId("user", newPublicId("user"))],
    );
    // A message far inside its live-academy retention: only the erasure path may delete it.
    await em.execute(
      `INSERT INTO messages (id, thread_id, tenant_id, sender_user_id, sender_kind, sender_name, body, attachments, sent_at, retain_until)
       VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, 'staff', 'Test Sender', 'Test body', '[]', now(), now() + interval '7 years')`,
      [
        fromPublicId("message", newPublicId("message")),
        threadId,
        fromPublicId("tenant", tenantId),
        fromPublicId("user", newPublicId("user")),
      ],
    );
  });
};

const count = async (tenantId: string) =>
  withTenant(orm, { tenantID: tenantId }, async (em) => {
    const [r] = await em.execute<{ n: number }[]>(
      `SELECT ((SELECT count(*) FROM threads) + (SELECT count(*) FROM messages))::int AS n`,
    );
    return r!.n;
  });

beforeAll(async () => {
  orm = await getOrm();
  await seed(A);
  await seed(B);
});

describe("messaging tenant erasure", () => {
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
