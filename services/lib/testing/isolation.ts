/* oxlint-disable vitest/expect-expect, vitest/valid-title, vitest/no-conditional-tests -- a suite factory: the titles and the cases come from the service, and each case is registered only when the service passes it. */
import { withGlobal, withTenant } from "@academorix/db";
import type { EntityManager, MikroORM } from "@mikro-orm/postgresql";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { AuthData } from "../auth-data";
import { countSql } from "./tables";

/*
 * The tenant-isolation suite every service's `isolation.test.ts` repeats. What repeats:
 *
 *   - tenant B calling A's records is `not_found` (update, delete, get);
 *   - a direct query inside `withTenant(A)` sees A's rows and `withTenant(B)` sees none;
 *   - RLS is fail-closed: a query with no tenant sees zero rows;
 *   - an ORM query outside `withTenant` is refused;
 *   - B cannot insert a row for A (RLS WITH CHECK).
 *
 * What the service passes: how to build two academies with A's records (`setup`), the calls B
 * makes (`notFound`), which entities and tables to look at, and the checks that only this
 * service has (`checks`, for example "B's list does not contain A's booking").
 *
 * Tenant, scope and user come from the worlds' AuthData, as in the real handlers. The suite
 * reads no secret and talks to the service only through the calls the service gives it.
 */

/** What the suite needs from a test academy. The service's own world type has more. */
export interface IsolationWorld {
  tenantId: string;
  owner: AuthData;
}

/** Both academies and whatever `setup` seeded for A (ids of A's records). */
export interface IsolationContext<W extends IsolationWorld, D> {
  A: W;
  B: W;
  data: D;
}

type Ctx<W extends IsolationWorld, D> = IsolationContext<W, D>;

export interface NotFoundCase<W extends IsolationWorld, D> {
  /** Starts with the verb ("update: B changing A's facility is not_found"). */
  title: string;
  /** Calls made as tenant B on A's records. Each must reject with `code`. */
  calls: ReadonlyArray<(t: Ctx<W, D>) => Promise<unknown>>;
  /** Default `not_found`: a tenant never learns that another academy's record exists. */
  code?: string;
  /** Checks that A still has its data after B's attempts. */
  after?: (t: Ctx<W, D>) => Promise<void>;
}

export interface CheckCase<W extends IsolationWorld, D> {
  title: string;
  run: (t: Ctx<W, D>) => Promise<void>;
}

export interface IsolationSuiteOptions<W extends IsolationWorld, D = undefined> {
  /** Used in the describe title: "facilities isolation". */
  name: string;
  /** The service's `getOrm`. */
  orm: () => Promise<MikroORM>;
  /** Builds the two academies and seeds A's records. Runs once, before the cases. */
  setup: () => Promise<{ A: W; B: W; data: D }>;
  /** Runs after the last case (restore a fake, for example). */
  teardown?: () => void | Promise<void>;
  /** Service-specific list / get checks. */
  checks?: ReadonlyArray<CheckCase<W, D>>;
  /** B's calls on A's records. */
  notFound?: ReadonlyArray<NotFoundCase<W, D>>;
  /**
   * Direct queries inside `withTenant`: returns a count per name. A's counts must all be above
   * zero (so the check cannot pass on an empty table) and B's must all be zero.
   */
  rows?: { count: (em: EntityManager, world: W) => Promise<Record<string, number>> };
  /** Tables read with no tenant set: each must answer zero rows although A and B have data. */
  failClosed?: { tables: readonly string[] };
  /**
   * An ORM query on a tenant entity, run on a fresh entity manager outside `withTenant`
   * (`(em) => em.find(BookingRow, {})`). It must be refused; `pattern` is the message it matches.
   */
  ormGuard?: { query: (em: EntityManager) => Promise<unknown>; pattern?: RegExp };
  /** An insert, run as B, that names A's tenant. RLS WITH CHECK must refuse it. */
  withCheck?: { insert: (em: EntityManager, t: Ctx<W, D>) => Promise<unknown> };
}

export function tenantIsolationSuite<W extends IsolationWorld, D = undefined>(
  opts: IsolationSuiteOptions<W, D>,
): void {
  const countSqls = (opts.failClosed?.tables ?? []).map((t) => ({
    table: t,
    sql: countSql(t, "tenantIsolationSuite"),
  }));

  describe(`${opts.name} isolation`, () => {
    let seeded: Ctx<W, D> | null = null;
    const ctx = (): Ctx<W, D> => {
      if (!seeded) throw new Error(`${opts.name} isolation: setup did not finish`);
      return seeded;
    };

    beforeAll(async () => {
      seeded = await opts.setup();
    });
    if (opts.teardown) afterAll(opts.teardown);

    for (const c of opts.checks ?? []) it(c.title, async () => c.run(ctx()));

    for (const c of opts.notFound ?? [])
      it(c.title, async () => {
        const t = ctx();
        for (const call of c.calls)
          await expect(call(t)).rejects.toMatchObject({ code: c.code ?? "not_found" });
        if (c.after) await c.after(t);
      });

    const rows = opts.rows;
    if (rows)
      it("direct query: withTenant(A) sees A's rows, withTenant(B) sees none", async () => {
        const t = ctx();
        const orm = await opts.orm();
        const count = (w: W) =>
          withTenant(orm, { tenantID: w.tenantId }, (em) => rows.count(em, w));
        const inA = await count(t.A);
        expect(Object.keys(inA).length).toBeGreaterThan(0);
        expect(Object.entries(inA).filter(([, n]) => n <= 0)).toEqual([]);
        expect(await count(t.B)).toEqual(Object.fromEntries(Object.keys(inA).map((k) => [k, 0])));
      });

    if (countSqls.length > 0)
      it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
        ctx();
        const orm = await opts.orm();
        for (const { table, sql } of countSqls) {
          const r = await withGlobal(orm, (em) => em.execute<{ n: number }[]>(sql));
          expect({ table, n: r[0]?.n }).toEqual({ table, n: 0 });
        }
      });

    const guard = opts.ormGuard;
    if (guard)
      it("an ORM query outside withTenant is refused", async () => {
        const orm = await opts.orm();
        await expect(guard.query(orm.em.fork())).rejects.toThrow(guard.pattern ?? /tenant/);
      });

    const check = opts.withCheck;
    if (check)
      it("tenant B cannot insert a row for tenant A (RLS WITH CHECK)", async () => {
        const t = ctx();
        const orm = await opts.orm();
        await expect(
          withTenant(orm, { tenantID: t.B.tenantId }, (em) => check.insert(em, t)),
        ).rejects.toThrow();
      });
  });
}
