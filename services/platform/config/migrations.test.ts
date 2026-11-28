import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { getOrm } from "./orm";
import { servicesDir } from "./test-world";

/** The one migration that writes data: the owner's all-on decision (28 Nov 2026, FIG-88). */
const OWNER_DECISION_MIGRATION = "3_owner_all_on_2026_11_28.up.sql";

/** Global by design (see 1_config.up.sql): platform-wide or per user, operator-written. */
const GLOBAL = [
  "flag_overrides_global",
  "flag_overrides_user",
  "override_history",
  "platform_change_history",
  "platform_status",
  "release_policies",
];

describe("config migrations", () => {
  it("flag_overrides_tenant is tenant-owned with RLS enabled + forced", async () => {
    const s = await rlsState(await getOrm());
    expect(s.get("flag_overrides_tenant")).toMatchObject({
      enabled: true,
      forced: true,
      has_policy: true,
      has_tenant_id: true,
    });
  });

  it("every other table is on the global allow-list and has no tenant_id", async () => {
    const s = await rlsState(await getOrm());
    const unprotected = [...s.values()].filter((t) => !t.enabled).map((t) => t.table);
    expect(unprotected.sort()).toEqual(GLOBAL);
    for (const t of GLOBAL) expect(s.get(t)?.has_tenant_id).toBe(false);
  });

  it("no migration inserts data but the owner's recorded decision, which writes only global overrides and their history", () => {
    // Production carries no seeded configuration: an absent row is the built-in default. The one
    // exception is a decision the owner made for every academy (28 Nov 2026, "all on now", FIG-88),
    // which writes global flag overrides with their history rows and nothing else
    // (owner-all-on.test.ts checks its keys, values, reason and idempotency).
    const dir = join(servicesDir(), "platform", "config", "migrations");
    const read = (f: string) => readFileSync(join(dir, f), "utf8").replace(/--.*$/gm, "");
    const files = readdirSync(dir).filter((n) => n.endsWith(".sql"));
    for (const f of files.filter((n) => n !== OWNER_DECISION_MIGRATION))
      expect(read(f), f).not.toMatch(/^\s*(INSERT\s+INTO|COPY\s|UPDATE\s+\w+\s+SET)/im);
    expect(files).toContain(OWNER_DECISION_MIGRATION);
    const owner = read(OWNER_DECISION_MIGRATION);
    expect(owner).not.toMatch(/^\s*(COPY\s|UPDATE\s+\w+\s+SET|DELETE\s|TRUNCATE\s)/im);
    const targets = [...owner.matchAll(/INSERT\s+INTO\s+(\w+)/gi)].map((m) => m[1]);
    expect(targets.sort()).toEqual(["flag_overrides_global", "override_history"]);
  });

  it("override_history is append-only", async () => {
    const orm = await getOrm();
    const conn = orm.em.fork().getConnection();
    // Insert a row first - triggers fire per-row, so an empty table returns []
    await conn.execute(`
      INSERT INTO override_history (id, layer, subject, key, before, after, reason, actor, at)
      VALUES (gen_random_uuid(), 'global', null, 'test', null, '{}', 'test', gen_random_uuid(), now())
    `);
    await expect(conn.execute(`DELETE FROM override_history`)).rejects.toThrow(/append-only/);
  });

  it("platform_change_history is append-only", async () => {
    const conn = (await getOrm()).em.fork().getConnection();
    await conn.execute(`
      INSERT INTO platform_change_history (id, kind, subject, before, after, reason, actor, at)
      VALUES (gen_random_uuid(), 'platform_status', '', null, '{}', 'append-only test row', gen_random_uuid(), now())
    `);
    await expect(conn.execute(`DELETE FROM platform_change_history`)).rejects.toThrow(
      /append-only/,
    );
    await expect(
      conn.execute(`UPDATE platform_change_history SET reason = 'rewritten'`),
    ).rejects.toThrow(/append-only/);
  });

  it("entities and migrations agree", async () => {
    expect(await schemaDrift(await getOrm())).toBe("");
  });
});
