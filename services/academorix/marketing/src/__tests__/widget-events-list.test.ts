import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { WIDGET_EVENTS } from "@academorix/domain";

const MIGRATIONS = join(__dirname, "../database/migrations");

/**
 * Reads the one up-migration named `<number>_<name>.up.sql`. Migrations are looked up by name, not
 * by number: a train may give a migration a new free number, and the pin below must follow it.
 */
function migration(name: string): string {
  const pattern = new RegExp(`^\\d+_${name}\\.up\\.sql$`);
  const found = readdirSync(MIGRATIONS).filter((file) => pattern.test(file));
  expect(found, `exactly one migration named ${name}`).toHaveLength(1);
  return readFileSync(join(MIGRATIONS, found[0]!), "utf8");
}

/**
 * The events a widget count may record are listed twice: in the domain (what the code accepts, and
 * what the Embed usage screen shows) and in the table's own CHECK (the site_widget_keys migration).
 * A new event in one and not the other makes every count of it fail the insert in production, so
 * the two lists are pinned to each other here. The site_widgets migration holds no list of events.
 */
describe("the allowed widget events", () => {
  it("the site_widget_keys migration lists exactly the events the domain allows", () => {
    const sql = migration("site_widget_keys");
    const listed = /event\s+text NOT NULL CHECK \(event IN \(([^)]*)\)\)/.exec(sql);
    expect(listed, "the events CHECK of site_widget_counts").not.toBeNull();
    const inTable = [...(listed?.[1] ?? "").matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
    expect([...inTable].sort()).toEqual([...WIDGET_EVENTS].sort());
  });

  it("is not later dropped or re-added with another list by the site_widgets migration", () => {
    const later = migration("site_widgets");
    expect(later).not.toMatch(/site_widget_counts/);
  });
});
