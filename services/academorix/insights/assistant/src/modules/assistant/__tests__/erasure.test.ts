import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import type { MikroORM } from "@mikro-orm/postgresql";
import { beforeAll, describe, expect, it } from "vitest";

import type { TenantErasureRequestedV1 } from "../../../../../../../platform/identity/tenancy/src/infra/topics";
import { onTenantErasure } from "../listeners/erasure.listener";
import { getOrm } from "../../../database/orm";

/*
 * assistant's tenant-erasure handler: `due` hard-deletes the academy's rows (and only them),
 * saved conversations and outside assistant consents included; `requested` / `cancelled` change nothing; a redelivery is a no-op.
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
      `INSERT INTO ai_drafts (id, tenant_id, asker_id, capability, locale, status, checks, model, created_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, 'test', 'en', 'generated', '[]', 'test-model', now())
       ON CONFLICT DO NOTHING`,
      [
        fromPublicId("aiDraft", newPublicId("aiDraft")),
        fromPublicId("tenant", tenantId),
        fromPublicId("user", newPublicId("user")),
      ],
    ),
  );

/** One saved conversation with a question and an answer (messages cascade from the thread). */
const seedThread = (tenantId: string) =>
  withTenant(orm, { tenantID: tenantId }, async (em) => {
    const thread = fromPublicId("aiThread", newPublicId("aiThread"));
    const user = fromPublicId("user", newPublicId("user"));
    const tenant = fromPublicId("tenant", tenantId);
    await em.execute(
      `INSERT INTO assistant_threads (id, tenant_id, user_id, title, created_at, updated_at, last_message_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, 'Who is missing?', now(), now(), now())`,
      [thread, tenant, user],
    );
    for (const [role, text] of [
      ["user", "Who is missing?"],
      ["assistant", "Two players."],
    ])
      await em.execute(
        `INSERT INTO assistant_messages (id, tenant_id, thread_id, user_id, role, text, status, created_at)
         VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, ?, ?, 'done', now())`,
        [fromPublicId("aiMessage", newPublicId("aiMessage")), tenant, thread, user, role, text],
      );
  });

/** One outside assistant consent (connector grant; the token hash only). */
const seedGrant = (tenantId: string) =>
  withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute(
      `INSERT INTO assistant_connector_grants
         (id, tenant_id, user_id, client_id, client_name, scopes, token_hash, created_at, expires_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, 'claude', 'Claude', '{billing.read}', md5(random()::text) || md5(random()::text), now(), now() + interval '90 days')`,
      [
        fromPublicId("aiConnectorGrant", newPublicId("aiConnectorGrant")),
        fromPublicId("tenant", tenantId),
        fromPublicId("user", newPublicId("user")),
      ],
    ),
  );

const countIn = async (tenantId: string, table: string) =>
  withTenant(orm, { tenantID: tenantId }, async (em) => {
    const [r] = await em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM ${table}`);
    return r!.n;
  });
const count = (tenantId: string) => countIn(tenantId, "ai_drafts");
const threads = async (tenantId: string) => ({
  threads: await countIn(tenantId, "assistant_threads"),
  messages: await countIn(tenantId, "assistant_messages"),
});

beforeAll(async () => {
  orm = await getOrm();
  await seed(A);
  await seed(B);
  await seedThread(A);
  await seedThread(B);
  await seedGrant(A);
  await seedGrant(B);
});

describe("assistant tenant erasure", () => {
  it("requested and cancelled delete nothing", async () => {
    await onTenantErasure(msg(A, "requested"));
    await onTenantErasure(msg(A, "cancelled"));
    expect(await count(A)).toBe(1);
    expect(await threads(A)).toEqual({ threads: 1, messages: 2 });
  });

  it("due erases this academy only, and a redelivery is a no-op", async () => {
    await onTenantErasure(msg(A, "due"));
    expect(await count(A)).toBe(0);
    await onTenantErasure(msg(A, "due"));
    expect(await count(A)).toBe(0);
    expect(await count(B)).toBe(1);
    // Saved conversations go too (threads and their messages); the other academy keeps its own.
    expect(await threads(A)).toEqual({ threads: 0, messages: 0 });
    expect(await threads(B)).toEqual({ threads: 1, messages: 2 });
    // Outside assistant consents go too.
    expect(await countIn(A, "assistant_connector_grants")).toBe(0);
    expect(await countIn(B, "assistant_connector_grants")).toBe(1);
  });
});
