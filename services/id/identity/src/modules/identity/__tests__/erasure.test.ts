import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import type { MikroORM } from "@mikro-orm/postgresql";
import { beforeAll, describe, expect, it } from "vitest";

import type { TenantErasureRequestedV1 } from "../../../../../../platform/tenancy/src/infra/topics";
import { db } from "../../../database/database";
import { eraseAcademyOauthGrants, onTenantErasure } from "../listeners/erasure.listener";
import { getOrm } from "../../../database/orm";

/*
 * identity's tenant-erasure handler: `due` removes the tenant link (memberships, API keys) —
 * the Figentra ID itself survives. `requested` / `cancelled` change nothing; a redelivery is a
 * no-op.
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
      `INSERT INTO memberships (id, tenant_id, user_id, status, created_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, 'active', now()) ON CONFLICT DO NOTHING`,
      [
        fromPublicId("tenantMember", newPublicId("tenantMember")),
        fromPublicId("tenant", tenantId),
        fromPublicId("user", newPublicId("user")),
      ],
    ),
  );

const count = async (tenantId: string) =>
  withTenant(orm, { tenantID: tenantId }, async (em) => {
    const [r] = await em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM memberships`);
    return r!.n;
  });

beforeAll(async () => {
  orm = await getOrm();
  await seed(A);
  await seed(B);
});

describe("identity tenant erasure", () => {
  it("requested and cancelled delete nothing", async () => {
    await onTenantErasure(msg(A, "requested"));
    await onTenantErasure(msg(A, "cancelled"));
    expect(await count(A)).toBe(1);
  });

  it("due removes this academy's links only, and a redelivery is a no-op", async () => {
    await onTenantErasure(msg(A, "due"));
    expect(await count(A)).toBe(0);
    await onTenantErasure(msg(A, "due"));
    expect(await count(A)).toBe(0);
    expect(await count(B)).toBe(1);
  });
});

describe("the academy erased takes its outside assistants' OAuth grants with it (ACA-2755)", () => {
  const C = newPublicId("tenant");
  const D = newPublicId("tenant");

  async function grantIn(tenantId: string): Promise<void> {
    const userId = newPublicId("user");
    await db.exec`
      INSERT INTO "user" (id, name, email, "emailVerified")
      VALUES (${userId}, 'OAuth Member', ${`${userId}@example.test`}, true)`;
    const client = `https://client.example.test/${userId}`;
    await db.exec`
      INSERT INTO oauth_clients (id, kind, name, redirect_uris, auth_method)
      VALUES (${client}, 'metadata_document', 'Test client', ${["https://client.example.test/cb"]}::text[], 'none')`;
    await db.exec`
      INSERT INTO oauth_grants (id, user_id, tenant_id, client_id, scopes, resource, expires_at)
      VALUES (${`oag_${userId}`}, ${userId}, ${tenantId}, ${client}, ${["schedule.read"]}::text[],
              'https://mcp.example.test', now() + interval '90 days')`;
  }

  const grants = async (tenantId: string) =>
    (
      await db.queryRow<{
        n: number;
      }>`SELECT count(*)::int AS n FROM oauth_grants WHERE tenant_id = ${tenantId}`
    )?.n ?? -1;

  it("requested and cancelled keep them; due deletes this academy's only; a redelivery is a no-op", async () => {
    await grantIn(C);
    await grantIn(C);
    await grantIn(D);
    await onTenantErasure(msg(C, "requested"));
    await onTenantErasure(msg(C, "cancelled"));
    expect(await grants(C)).toBe(2);
    await onTenantErasure(msg(C, "due"));
    expect(await grants(C)).toBe(0);
    expect(await grants(D)).toBe(1);
    expect(await eraseAcademyOauthGrants(C)).toBe(0);
  });
});
