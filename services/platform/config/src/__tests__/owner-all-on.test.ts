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
const RAW = readFileSync(join(__dirname, "../database/migrations", FILE), "utf8");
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
/**
 * What stays off in production after the decision. Workforce was in this list until the CTO's
 * ruling of 2 Dec 2026 (FIG-88) switched its code default on; this migration still never names it.
 */
const STAY_OFF = [
  "community",
  "globalIds",
  "mediaday",
  "wearables",
  "video.analysis",
  "video.analysis.runner",
  "billing.packs.video",
];
const NIL_USER = "00000000-0000-0000-0000-000000000000";
/** Plain views of the catalogue and the pilot-off list, read by a key from the SQL text. */
const CATALOGUE: Readonly<Record<string, { kind: string }>> = FLAG_CATALOGUE;
const PILOT_OFF: readonly string[] = PILOT_OFF_MODULES;
const REASON = "owner decision 28 Nov, all on (FIG-88), system actor";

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

  it("never names a kept-off key, the public help chat, its cap or the Help Centre Assistant in SQL", () => {
    for (const k of [
      ...STAY_OFF,
      "ai.publicHelp",
      "ai.publicHelp.dailyCapCredits",
      "ai.publicHelp.docs",
    ])
      expect([k, SQL.includes(`'${k}'`)]).toEqual([k, false]);
    // Workforce is on by its code default (CTO ruling 2 Dec 2026, FIG-88), not by this migration.
    expect(SQL.includes("'workforce'")).toBe(false);
    // The kept-off modules are still off by default in production (mediaday: AI portraits of
    // children, off until its privacy assessment is signed).
    for (const k of ["community", "globalIds", "mediaday", "wearables"]) {
      if (!isModuleKey(k)) throw new Error(`${k} is not a module key`);
      expect([k, MODULE_FLAGS[k].pilot]).toEqual([k, false]);
    }
  });

  it("writes true only, as the system actor, with the owner's reason and nothing else in the history", () => {
    expect(SQL).not.toMatch(/'false'/);
    expect(SQL.match(/'true'::jsonb/g)).toHaveLength(1);
    expect(SQL).toContain(`'${REASON}'`);
    expect(SQL.match(new RegExp(`'${NIL_USER}'::uuid`, "g"))).toHaveLength(2);
    // The history row: global layer, no subject, no "before" (the override did not exist), the
    // value the insert returned, the reason, the system actor and no idempotency key.
    const flat = SQL.replace(/\s+/g, " ");
    expect(flat).toContain(
      "INSERT INTO override_history (id, layer, subject, key, before, after, reason, actor, idempotency_key, at) " +
        `SELECT gen_random_uuid(), 'global', NULL, c.key, NULL, c.value, '${REASON}', '${NIL_USER}'::uuid, NULL, now() ` +
        "FROM created c;",
    );
  });

  it("never overwrites an existing global override, and writes history only for an override it created", () => {
    // CTO ruling 28 Nov 2026 (FIG-88): a key that already has a global override, on or off and set
    // by anyone, is left as it is; a second run therefore writes nothing.
    expect(SQL).toMatch(
      /INSERT INTO flag_overrides_global[\s\S]*?FROM wanted w\s+ON CONFLICT \(key\) DO NOTHING\s+RETURNING key, value/,
    );
    expect(SQL).not.toMatch(/DO UPDATE/i);
    expect(SQL).not.toMatch(/\bUPDATE\s+\w+\s+SET\b/i);
    expect(SQL).not.toMatch(/\b(DELETE|TRUNCATE|MERGE|COPY)\b/i);
    // The history reads only the rows the insert returned (the ones it created), never `wanted`.
    expect(SQL).toMatch(/created AS \(\s*INSERT INTO flag_overrides_global/);
    expect(SQL).toMatch(/INSERT INTO override_history[\s\S]*?FROM created c;\s*$/);
    expect(SQL.match(/FROM wanted/g)).toHaveLength(1);
    // One statement: nothing runs outside the guarded write.
    expect(
      SQL.trim()
        .split(";")
        .filter((s) => s.trim() !== ""),
    ).toHaveLength(1);
  });
});
