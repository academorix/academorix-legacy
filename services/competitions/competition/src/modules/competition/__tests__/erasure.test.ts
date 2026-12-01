import { createHash } from "node:crypto";

import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import type { MikroORM } from "@mikro-orm/postgresql";
import { beforeAll, describe, expect, it } from "vitest";

import type { TenantErasureRequestedV1 } from "../../../../../../platform/tenancy/src/infra/topics";
import { onTenantErasure } from "../listeners/erasure.listener";
import { getOrm } from "../../../database/orm";

/*
 * competition's tenant-erasure handler: `due` hard-deletes the academy's rows (and only them);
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
      `INSERT INTO comp_teams (id, tenant_id, scope_id, scope_path, name, sport_key, age_group, level, status, updated_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, 'root', 'U10', 'football', 'U10', 'academy', 'active', now())
       ON CONFLICT DO NOTHING`,
      [
        fromPublicId("team", newPublicId("team")),
        fromPublicId("tenant", tenantId),
        fromPublicId("scope", newPublicId("scope")),
      ],
    ),
  );

/** A global scoreboard token row (hash + ids) for the academy. */
const seedToken = (tenantId: string) =>
  withGlobal(orm, (em) =>
    em.execute(
      `INSERT INTO scoreboard_tokens (token_hash, link_id, tenant_id, expires_at)
       VALUES (?, ?::uuid, ?::uuid, now() + interval '1 hour')`,
      [
        createHash("sha256").update(`erasure-test:${tenantId}`).digest("hex"),
        fromPublicId("scoreboardLink", newPublicId("scoreboardLink")),
        fromPublicId("tenant", tenantId),
      ],
    ),
  );

const tokens = async (tenantId: string) =>
  withGlobal(orm, async (em) => {
    const [r] = await em.execute<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM scoreboard_tokens WHERE tenant_id = ?::uuid`,
      [fromPublicId("tenant", tenantId)],
    );
    return r?.n ?? 0;
  });

const count = async (tenantId: string) =>
  withTenant(orm, { tenantID: tenantId }, async (em) => {
    const [r] = await em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM comp_teams`);
    return r!.n;
  });

beforeAll(async () => {
  orm = await getOrm();
  await seed(A);
  await seed(B);
  await seedToken(A);
  await seedToken(B);
});

describe("competition tenant erasure", () => {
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

  it("due also deletes the academy's global scoreboard tokens, and only its own", async () => {
    expect(await tokens(A)).toBe(0);
    expect(await tokens(B)).toBe(1);
  });
});
