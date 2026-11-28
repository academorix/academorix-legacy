import { readFileSync } from "node:fs";
import { join } from "node:path";

import { FLAG_CATALOGUE, MODULE_FLAGS, PILOT_OFF_MODULES, isModuleKey } from "@academorix/api";
import { describe, expect, it } from "vitest";

/*
 * The owner's "all on now" (28 Nov 2026, logged on FIG-88), as config migration 3 writes it. Pure:
 * reads the SQL text only, so it runs without a database (owner-all-on-store.test.ts runs the same
 * SQL against the test database under `encore test`, twice, and reads what it stored).
 */

const FILE = "3_owner_all_on_2026_11_28.up.sql";
const RAW = readFileSync(join(__dirname, "migrations", FILE), "utf8");
/** The statement without its comments (a kept-off key may be named in a comment, never in SQL). */
const SQL = RAW.replace(/--.*$/gm, "");

/** The seventeen modules the owner switched on (D2, ACA-2011, had cut them for the Oryx pilot). */
const ALL_ON = [
  "awards",
  "bookings",
  "competition",
  "enrollment",
  "expenses",
  "financeOps",
  "goals",
  "identityDocuments",
  "marketing",
  "messages",
  "pathways",
  "payments",
  "payroll",
  "performance",
  "privateSessions",
  "studio",
  "trials",
];
/** What stays off in production after the decision. */
const STAY_OFF = [
  "community",
  "globalIds",
  "wearables",
  "workforce",
  "video.analysis",
  "video.analysis.runner",
  "billing.packs.video",
];
const NIL_USER = "00000000-0000-0000-0000-000000000000";
/** Plain views of the catalogue and the pilot-off list, read by a key from the SQL text. */
const CATALOGUE: Readonly<Record<string, { kind: string }>> = FLAG_CATALOGUE;
const PILOT_OFF: readonly string[] = PILOT_OFF_MODULES;
const REASON = "owner decision 28 Nov, all on (FIG-88)";

/** The keys in the `wanted (key) AS (VALUES …)` list. */
function wantedKeys(sql: string): string[] {
  const block = /wanted\s*\(key\)\s*AS\s*\(\s*VALUES([\s\S]*?)\n\)/i.exec(sql);
  if (!block) return [];
  return [...(block[1] ?? "").matchAll(/\('([A-Za-z.]+)'\)/g)].map((m) => m[1] ?? "");
}

describe("config migration 3: the owner's all-on decision (28 Nov 2026, FIG-88)", () => {
  it("names exactly the seventeen modules, once each", () => {
    const keys = wantedKeys(SQL);
    expect(keys).toHaveLength(17);
    expect([...keys].sort()).toEqual(ALL_ON);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("every key is a module flag the code default now agrees with", () => {
    for (const k of wantedKeys(SQL)) {
      expect([k, CATALOGUE[k]?.kind]).toEqual([k, "module"]);
      if (!isModuleKey(k)) throw new Error(`${k} is not a module key`);
      expect([k, MODULE_FLAGS[k].pilot]).toEqual([k, true]);
      expect([k, PILOT_OFF.includes(k)]).toEqual([k, false]);
    }
  });

  it("never names a kept-off key, the public help chat or its cap in SQL", () => {
    for (const k of [...STAY_OFF, "ai.publicHelp", "ai.publicHelp.dailyCapCredits"])
      expect([k, SQL.includes(`'${k}'`)]).toEqual([k, false]);
    // The four kept-off modules are still off by default in production.
    for (const k of ["community", "globalIds", "wearables", "workforce"] as const)
      expect([k, MODULE_FLAGS[k].pilot]).toEqual([k, false]);
  });

  it("writes true only, as the system actor, with the owner's reason", () => {
    expect(SQL).not.toMatch(/'false'/);
    expect(SQL.match(/'true'::jsonb/g)?.length).toBeGreaterThanOrEqual(3);
    expect(SQL).toContain(`'${REASON}'`);
    expect(SQL.match(new RegExp(`'${NIL_USER}'::uuid`, "g"))).toHaveLength(2);
    expect(SQL).toMatch(/INSERT INTO override_history[\s\S]*'global', NULL/);
  });

  it("is idempotent: only a key not already on is written, and an existing row is updated only when it differs", () => {
    // `changed` keeps a key only while its stored value is not true: a second run selects nothing,
    // so neither the history nor the override table is written.
    expect(SQL).toMatch(/LEFT JOIN flag_overrides_global g ON g\.key = w\.key/);
    expect(SQL).toMatch(/WHERE g\.value IS DISTINCT FROM 'true'::jsonb/);
    // Both writes read from `changed`, never from `wanted`.
    expect(SQL).toMatch(/INSERT INTO override_history[\s\S]*?FROM changed c/);
    expect(SQL).toMatch(/INSERT INTO flag_overrides_global[\s\S]*?FROM changed c/);
    expect(SQL).not.toMatch(/FROM wanted\s*\)?\s*$/m);
    // No duplicate row on a conflict, and no rewrite of a row that already says the same.
    expect(SQL).toMatch(
      /ON CONFLICT \(key\) DO UPDATE[\s\S]*WHERE flag_overrides_global\.value IS DISTINCT FROM EXCLUDED\.value;/,
    );
    // One statement: nothing runs outside the guarded write.
    expect(
      SQL.trim()
        .split(";")
        .filter((s) => s.trim() !== ""),
    ).toHaveLength(1);
  });
});
