// Academorix file contract:
// Purpose: keeps the video-analysis seed excuses (COVERAGE_EXEMPT, TOP_UP_FILLED_TABLES) in step with the service's migrations, so a table added by a later migration (ACA-2506 phase B added video_blurs) is excused or filled by the demo top-up before the Encore demo-data test ever runs.
// Boundary: pure: reads the service's migration SQL files and two constant lists; no Encore, no database.
// Runtime: vitest
// Governing contract: apps/academorix/help/src/internal/adr/0073-video-analysis-cpu-doha.md

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { COVERAGE_EXEMPT } from "../coverage-exempt";
import { TOP_UP_FILLED_TABLES } from "../top-up";

const MIGRATIONS = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../../academorix/coaching/video-analysis/src/database/migrations",
);

/** Tables the up migrations create and no later migration drops. */
const migratedTables = (): string[] => {
  const live = new Set<string>();
  for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith(".up.sql"))) {
    const sql = readFileSync(join(MIGRATIONS, file), "utf8");
    for (const m of sql.matchAll(/^\s*CREATE TABLE\s+(?:IF NOT EXISTS\s+)?([a-z_]+)/gim))
      live.add(m[1] ?? "");
    for (const m of sql.matchAll(/^\s*DROP TABLE\s+(?:IF EXISTS\s+)?([a-z_]+)/gim))
      live.delete(m[1] ?? "");
  }
  live.delete("");
  return [...live].sort();
};

/** `known_tenants` is the one global table of the service: no tenant column, so no coverage row. */
const tenantTables = () => migratedTables().filter((t) => t !== "known_tenants");

const excused = () =>
  Object.keys(COVERAGE_EXEMPT)
    .filter((k) => k.startsWith("video-analysis."))
    .map((k) => k.slice("video-analysis.".length))
    .sort();

describe("video-analysis seed coverage list against its migrations", () => {
  it("finds the tables the migrations create, video_blurs among them", () => {
    const tables = tenantTables();
    expect(tables).toContain("video_matches");
    expect(tables).toContain("video_blurs");
  });

  it("the base seed excuses every tenant-owned table, video_blurs included", () => {
    const listed = excused();
    expect(tenantTables().filter((t) => !listed.includes(t))).toEqual([]);
    expect(listed).toContain("video_blurs");
  });

  it("nothing excused is a table the migrations no longer create", () => {
    const tables = tenantTables();
    expect(excused().filter((t) => !tables.includes(t))).toEqual([]);
  });

  it("every table the top-up fills is a real, excused table; the blur table is not one it fills", () => {
    const filled = TOP_UP_FILLED_TABLES["video-analysis"];
    const tables = tenantTables();
    const listed = excused();
    expect(filled.filter((t) => !tables.includes(t))).toEqual([]);
    expect(filled.filter((t) => !listed.includes(t))).toEqual([]);
    expect(filled).not.toContain("video_blurs");
  });

  it("the reason given for video_blurs names why the demo never makes one", () => {
    const reason = COVERAGE_EXEMPT["video-analysis.video_blurs"] ?? "";
    expect(reason).toMatch(/GPU/);
    expect(reason).toMatch(/fake runner/);
  });
});
