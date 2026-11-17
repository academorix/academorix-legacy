import { newPublicId, withTenant } from "@academorix/db";
import type { EntityManager, MikroORM } from "@mikro-orm/postgresql";
import { beforeAll, describe, expect, it } from "vitest";

import type { TenantErasureRequestedV1 } from "../../platform/tenancy/events";
import { countSql } from "./tables";

/*
 * The erasure suite every service's `erasure.test.ts` repeats: `due` hard-deletes the academy's
 * rows (and only them); `requested` and `cancelled` change nothing; a redelivery is a no-op.
 *
 * The service passes its handler, one table to count and a seed for one row. A service that also
 * owns objects outside the database (files) adds `extra` to prepare them, check them after `due`
 * and clean up.
 */

export type ErasureKind = TenantErasureRequestedV1["kind"];

/** The message the tenancy service publishes, for a test tenant. Deterministic apart from the time. */
export function erasureMessage(
  tenantId: string,
  kind: ErasureKind,
  now: () => Date = () => new Date(),
): TenantErasureRequestedV1 {
  return {
    version: 1,
    dedupeKey: `erasure:${tenantId}:test:${kind}`,
    tenantId,
    kind,
    source: "owner",
    eraseAfter: null,
    occurredAt: now().toISOString(),
  };
}

export interface ErasureExtra<S> {
  /** Runs before `due` for tenant A, with both tenant ids. Whatever it returns reaches `afterDue`. */
  prepare: (tenants: { a: string; b: string }) => Promise<S>;
  /** Runs after the first `due` for A (A is gone, B is untouched) and before the redelivery. */
  afterDue: (state: S, tenants: { a: string; b: string }) => Promise<void>;
  /** Runs last, also when a check failed: remove what `prepare` left behind (for example B's objects). */
  cleanup?: (state: S, tenants: { a: string; b: string }) => Promise<void>;
}

export interface ErasureSuiteOptions<S = void> {
  /** Used in the describe title: "facilities tenant erasure". */
  name: string;
  /** The service's `getOrm`. */
  orm: () => Promise<MikroORM>;
  /** The service's tenant-erasure handler (`onTenantErasure`). */
  handler: (msg: TenantErasureRequestedV1) => Promise<unknown>;
  /** A tenant table the handler empties; the suite counts its rows per tenant. */
  table: string;
  /** Inserts one row into `table` for the tenant. Runs inside `withTenant`. */
  seed: (em: EntityManager, tenantId: string) => Promise<unknown>;
  /** Objects outside the database, when the service owns some. */
  extra?: ErasureExtra<S>;
}

export function erasureSuite<S = void>(opts: ErasureSuiteOptions<S>): void {
  const sql = countSql(opts.table, "erasureSuite");
  const A = newPublicId("tenant");
  const B = newPublicId("tenant");
  const tenants = { a: A, b: B };
  let orm: MikroORM;

  const count = (tenantId: string) =>
    withTenant(orm, { tenantID: tenantId }, async (em) => {
      const [r] = await em.execute<{ n: number }[]>(sql);
      return r!.n;
    });

  describe(`${opts.name} tenant erasure`, () => {
    beforeAll(async () => {
      orm = await opts.orm();
      for (const id of [A, B]) await withTenant(orm, { tenantID: id }, (em) => opts.seed(em, id));
    });

    it("requested and cancelled delete nothing", async () => {
      await opts.handler(erasureMessage(A, "requested"));
      await opts.handler(erasureMessage(A, "cancelled"));
      expect(await count(A)).toBe(1);
    });

    it("due erases this academy only, and a redelivery is a no-op", async () => {
      const extra = opts.extra;
      const prepared = extra ? { extra, state: await extra.prepare(tenants) } : null;
      try {
        await opts.handler(erasureMessage(A, "due"));
        expect(await count(A)).toBe(0);
        if (prepared) await prepared.extra.afterDue(prepared.state, tenants);
        await opts.handler(erasureMessage(A, "due"));
        expect(await count(A)).toBe(0);
        expect(await count(B)).toBe(1);
      } finally {
        if (prepared?.extra.cleanup) await prepared.extra.cleanup(prepared.state, tenants);
      }
    });
  });
}
