import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/*
 * The widget usage caps are written twice: in the code (countWidgetEvent and the sweep in
 * site-widget-keys.ts) and in the table's own trigger (migration site_widget_counts_cap, ACA-925).
 * A number changed in one and not the other would make the table fold or refuse what the code
 * accepts, or keep rows the purge no longer reaches, so the two are pinned to each other here.
 * Read as text: the numbers are compared without loading the service.
 */

const MIGRATIONS = join(__dirname, "../../../database/migrations");

/** The one up-migration named `<number>_<name>.up.sql` (by name: a train may renumber it). */
function migration(name: string): string {
  const pattern = new RegExp(`^\\d+_${name}\\.up\\.sql$`);
  const found = readdirSync(MIGRATIONS).filter((file) => pattern.test(file));
  expect(found, `exactly one migration named ${name}`).toHaveLength(1);
  return readFileSync(join(MIGRATIONS, found.join("")), "utf8");
}

const code = readFileSync(join(__dirname, "../actions/site-widget-keys.action.ts"), "utf8");

/** The number a `const NAME = <n>;` in site-widget-keys.ts holds. */
function constant(name: string): number {
  const m = new RegExp(`const ${name} = (\\d+);`).exec(code);
  expect(m, `${name} in site-widget-keys.ts`).not.toBeNull();
  return Number(m?.[1]);
}

/** The SQL with its `--` comments removed (the rules, not the prose about them). */
const sql = migration("site_widget_counts_cap").replace(/--[^\n]*/g, "");

describe("the widget usage caps in the code and in the table (ACA-925)", () => {
  it("the trigger folds at the code's per-key and per-academy numbers", () => {
    expect(sql).toContain(`>= ${constant("UNLISTED_ORIGINS_PER_DAY")}`);
    expect(sql).toContain(`>= ${constant("UNLISTED_ORIGINS_PER_DAY_ACADEMY")}`);
    const folds = [...sql.matchAll(/>= (\d+)/g)].map((m) => Number(m[1]));
    expect(folds.sort((a, b) => a - b)).toEqual(
      [constant("UNLISTED_ORIGINS_PER_DAY"), constant("UNLISTED_ORIGINS_PER_DAY_ACADEMY")].sort(
        (a, b) => a - b,
      ),
    );
  });

  it("the trigger folds into the code's bucket name", () => {
    const other = /export const OTHER_ORIGIN = "([a-z]+)";/.exec(code)?.[1];
    expect(other).toBe("other");
    expect(sql).toContain(`NEW.origin := '${other}'`);
    expect(sql).toContain(`origin = '${other}' OR origin ~`);
  });

  it("the table's day window is the sweep's: nothing is written that the purge would already delete", () => {
    const keep = constant("COUNTS_KEEP_DAYS");
    expect(sql).toContain(`NEW.day < current_date - ${keep}`);
    expect(sql).toContain("NEW.day > current_date");
    // The sweep deletes `day < current_date - COUNTS_KEEP_DAYS`, the same edge.
    expect(code).toMatch(/day < current_date - \?[\s\S]{0,200}COUNTS_KEEP_DAYS/);
  });

  it("the wait for the academy's lock is bounded, and a timeout or deadlock folds instead of failing", () => {
    expect(sql).toMatch(/SET lock_timeout = '\d+m?s'/);
    expect(sql).toMatch(
      /EXCEPTION WHEN lock_not_available OR deadlock_detected THEN\s+NEW\.origin := 'other';/,
    );
    expect(sql).toContain("to_char(NEW.day, 'YYYY-MM-DD')");
    expect(sql).not.toMatch(/NEW\.day::text/);
  });

  it("a counted row's key columns are fixed by a BEFORE UPDATE trigger", () => {
    expect(sql).toMatch(
      /CREATE TRIGGER site_widget_counts_fixed BEFORE UPDATE ON site_widget_counts/,
    );
    for (const column of ["tenant_id", "day", "key_id", "origin", "listed"])
      expect(sql).toContain(`NEW.${column} IS DISTINCT FROM OLD.${column}`);
  });
});
