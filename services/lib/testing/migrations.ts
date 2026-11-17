import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import type { MikroORM } from "@mikro-orm/postgresql";
import { describe, expect, it } from "vitest";

/*
 * The migrations suite every service's `migrations.test.ts` repeats: each tenant-owned table has
 * RLS enabled and forced with a tenant policy, the tables without RLS are exactly the known
 * (global by design) list, and the entities and the SQL migrations agree.
 *
 * The service passes what is specific to it: its name, its ORM, its tenant tables, and the
 * global tables (none by default). Nothing here reads a secret or a tenant id.
 */

export interface MigrationsSuiteOptions {
  /** Used in the describe title: "facilities migrations". */
  name: string;
  /** The service's `getOrm`. */
  orm: () => Promise<MikroORM>;
  /** Every table that holds tenant data. Each must have RLS enabled + forced and a tenant policy. */
  tenantTables: readonly string[];
  /**
   * Tables that are global by design (no RLS): ids, queues, caches. The suite compares the tables
   * without RLS with this list exactly, so a new table without RLS fails until it is named here.
   * Default: none.
   */
  globalTables?: readonly string[];
}

/** Code-point order, so the comparison does not depend on the locale of the machine. */
export const sortedNames = (names: Iterable<string>): string[] =>
  [...names].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

export function migrationsSuite(opts: MigrationsSuiteOptions): void {
  const expectedGlobal = sortedNames(opts.globalTables ?? []);

  describe(`${opts.name} migrations`, () => {
    it("every tenant-owned table has RLS enabled + forced with a tenant policy", async () => {
      const s = await rlsState(await opts.orm());
      for (const t of opts.tenantTables)
        expect({ table: t, ...s.get(t) }).toMatchObject({
          table: t,
          enabled: true,
          forced: true,
          has_policy: true,
          has_tenant_id: true,
        });
    });

    it("tables without RLS are exactly the known global list", async () => {
      const s = await rlsState(await opts.orm());
      expect(sortedNames([...s.values()].filter((t) => !t.enabled).map((t) => t.table))).toEqual(
        expectedGlobal,
      );
    });

    it("entities and migrations agree", async () => {
      expect(await schemaDrift(await opts.orm())).toBe("");
    });
  });
}
