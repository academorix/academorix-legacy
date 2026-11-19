import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { WIDGET_EVENTS } from "@academorix/domain";

/**
 * The events a widget count may record are listed twice: in the domain (what the code accepts, and
 * what the Embed usage screen shows) and in the table's own CHECK (migration 23). A new event in one
 * and not the other makes every count of it fail the insert in production, so the two lists are
 * pinned to each other here. Migration 25 holds no list of events.
 */
describe("the allowed widget events", () => {
  const sql = readFileSync(join(__dirname, "migrations", "23_site_widget_keys.up.sql"), "utf8");
  const listed = /event\s+text NOT NULL CHECK \(event IN \(([^)]*)\)\)/.exec(sql);

  it("migration 23 lists exactly the events the domain allows", () => {
    expect(listed, "the events CHECK of site_widget_counts").not.toBeNull();
    const inTable = [...(listed?.[1] ?? "").matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
    expect([...inTable].sort()).toEqual([...WIDGET_EVENTS].sort());
  });

  it("is not later dropped or re-added with another list by migration 25", () => {
    const later = readFileSync(join(__dirname, "migrations", "25_site_widgets.up.sql"), "utf8");
    expect(later).not.toMatch(/site_widget_counts/);
  });
});
