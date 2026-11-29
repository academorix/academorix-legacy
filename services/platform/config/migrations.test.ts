import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { getOrm } from "./orm";
import { servicesDir } from "./test-world";

/**
 * Global by design (see 1_config.up.sql): platform-wide or per user, operator-written.
 * `flag_attestations` (6_flag_attestations.up.sql, ACA-2587) is platform-operator data too.
 */
const GLOBAL = [
  "flag_attestations",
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

  it("no migration inserts data (production never carries seeded configuration)", () => {
    const dir = join(servicesDir(), "platform", "config", "migrations");
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".sql"))) {
      const sql = readFileSync(join(dir, f), "utf8").replace(/--.*$/gm, "");
      expect(sql, f).not.toMatch(/^\s*(INSERT\s+INTO|COPY\s|UPDATE\s+\w+\s+SET)/im);
    }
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

  it("flag_attestations is append-only", async () => {
    const conn = (await getOrm()).em.fork().getConnection();
    await conn.execute(`
      INSERT INTO flag_attestations (id, key, state, version, history_id, actor, at)
      VALUES (gen_random_uuid(), 'append-only.test', 'attested', 'v1', gen_random_uuid(), gen_random_uuid(), now())
    `);
    await expect(conn.execute(`DELETE FROM flag_attestations`)).rejects.toThrow(/append-only/);
    await expect(conn.execute(`UPDATE flag_attestations SET version = 'v2'`)).rejects.toThrow(
      /append-only/,
    );
    await expect(conn.execute(`TRUNCATE flag_attestations`)).rejects.toThrow(/append-only/);
  });

  it("flag_attestations never holds an attestation without an actor, a time or a version", async () => {
    const conn = (await getOrm()).em.fork().getConnection();
    for (const [actor, at, version] of [
      ["NULL", "now()", "'v1'"],
      ["gen_random_uuid()", "NULL", "'v1'"],
      ["gen_random_uuid()", "now()", "NULL"],
      ["gen_random_uuid()", "now()", "''"],
    ])
      await expect(
        conn.execute(`
          INSERT INTO flag_attestations (id, key, state, version, history_id, actor, at)
          VALUES (gen_random_uuid(), 'shape.test', 'attested', ${version}, gen_random_uuid(), ${actor}, ${at})
        `),
      ).rejects.toThrow();
    await expect(
      conn.execute(`
        INSERT INTO flag_attestations (id, key, state, version, history_id, actor, at)
        VALUES (gen_random_uuid(), 'shape.test', 'signed', 'v1', gen_random_uuid(), gen_random_uuid(), now())
      `),
    ).rejects.toThrow();
  });

  it("entities and migrations agree", async () => {
    expect(await schemaDrift(await getOrm())).toBe("");
  });
});
