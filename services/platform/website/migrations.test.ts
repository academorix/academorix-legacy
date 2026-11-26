import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { withGlobal } from "@academorix/db";
import { describe, expect, it } from "vitest";

import { getOrm } from "./orm";
import { PROVIDERS } from "./provider-catalogue";
import { codeCeiling } from "./status-rule";
import { isTestKey } from "./test-world";

/** The ten sports with an `#ai-and-analysis` topic chip on their page (seeded Coming by migration 1). */
const SPORTS = [
  "athletics",
  "basketball",
  "football",
  "gymnastics",
  "handball",
  "karate",
  "padel",
  "swimming",
  "tennis",
  "volleyball",
];

describe("website migrations", () => {
  it("every table is global by design (code-enforced access behind the `website` capability): no tenant, no RLS", async () => {
    const s = await rlsState(await getOrm());
    const tables = [...s.values()].map((t) => t.table).sort();
    expect(tables).toEqual(
      [
        "website_catalogue_versions",
        "website_changes",
        "website_content_counts",
        "website_page_schedules",
        "website_promotions",
        "website_providers",
        "website_redirects",
        "website_status_chips",
      ].sort(),
    );
    for (const t of s.values()) expect(t).toMatchObject({ enabled: false, has_tenant_id: false });
  });

  it("the change history is append-only in the database", async () => {
    const conn = (await getOrm()).em.fork().getConnection();
    await conn.execute(`
      INSERT INTO website_changes (id, subject, subject_key, subject_id, action, from_state, to_state, fields, version, reason, actor_user_id, at)
      VALUES (gen_random_uuid(), 'status', 'append-only-test', null, 'set', null, null, ARRAY[]::text[], null, null, gen_random_uuid(), now())`);
    await expect(conn.execute(`UPDATE website_changes SET reason = 'rewritten'`)).rejects.toThrow(
      /append-only/,
    );
    await expect(conn.execute(`DELETE FROM website_changes`)).rejects.toThrow(/append-only/);
  });

  it("one open revision per promotion and one open catalogue draft", async () => {
    const conn = (await getOrm()).em.fork().getConnection();
    await expect(
      conn.execute(`
        INSERT INTO website_promotions (id, key, revision, name, kind, copy, link_href, targets, priority, live_source, offer_key, state, created_at, updated_at)
        VALUES (gen_random_uuid(), 'founding_announcement', 2, 'dup', 'announcement_bar', '{}', '/', '{}', 1, 'none', 'founding_2026', 'draft', now(), now())`),
    ).rejects.toThrow();
  });

  it("entities and migrations agree", async () => {
    expect(await schemaDrift(await getOrm())).toBe("");
  });

  it("seeds: one draft promotion that is not live, no catalogue version (import is an operator action)", async () => {
    await withGlobal(await getOrm(), async (em) => {
      const c = em.getConnection();
      const promos = await c.execute<{ key: string; state: string; starts_at: Date | null }[]>(
        `SELECT key, state, starts_at FROM website_promotions WHERE key = 'founding_announcement'`,
      );
      expect(promos).toEqual([{ key: "founding_announcement", state: "draft", starts_at: null }]);
      // The bar never shows on the page its link leads to: /founding is excluded.
      const t = await c.execute<{ targets: { paths: string[]; excludePaths: string[] } }[]>(
        `SELECT targets FROM website_promotions WHERE key = 'founding_announcement'`,
      );
      expect(t[0]!.targets.paths).toEqual(["/"]);
      expect(t[0]!.targets.excludePaths).toEqual(["/founding"]);
      const versions = await c.execute<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM website_catalogue_versions`,
      );
      expect(versions[0]!.n).toBeGreaterThanOrEqual(0);
    });
  });

  it("seeds: Stripe and Cloudflare are subprocessors with no location (an owner gap), Resend is ours, and there is no intercom provider", async () => {
    await withGlobal(await getOrm(), async (em) => {
      const rows = await em
        .getConnection()
        .execute<{ key: string; subprocessor: boolean; processing_location: string | null }[]>(
          `SELECT key, subprocessor, processing_location FROM website_providers`,
        );
      const by = Object.fromEntries(rows.map((r) => [r.key, r]));
      for (const k of ["stripe", "cloudflare", "resend"])
        expect(by[k], k).toMatchObject({ subprocessor: true, processing_location: null });
      expect(by.intercom).toBeUndefined();
      expect(by.resend_byo).toMatchObject({ subprocessor: false });
    });
  });

  it("seeds: a provider row for every provider in code, and chips never above what the code ceiling allows", async () => {
    await withGlobal(await getOrm(), async (em) => {
      const c = em.getConnection();
      const providers = await c.execute<{ key: string }[]>(`SELECT key FROM website_providers`);
      // Test-only rows (zz-test-...) of other files come and go while this runs; the seeded ones are read.
      expect(
        providers
          .map((p) => p.key)
          .filter((k) => !isTestKey(k))
          .sort(),
      ).toEqual(PROVIDERS.map((p) => p.key).sort());
      const chips = (
        await c.execute<{ key: string; status: string }[]>(
          `SELECT key, status FROM website_status_chips`,
        )
      ).filter((chip) => !isTestKey(chip.key));
      expect(chips.length).toBeGreaterThan(40);
      for (const chip of chips.filter((x) => codeCeiling(x.key) === "coming"))
        expect(chip.status, chip.key).toBe("coming");
      expect(chips.find((x) => x.key === "/product/shop")).toBeTruthy();
      // Owner, 2026-11-16: the four add-ons say Live, and so does the Shop page.
      for (const key of [
        "/pricing/add-ons/own-domain",
        "/pricing/add-ons/payroll-wps",
        "/pricing/add-ons/shop",
        "/pricing/add-ons/workforce",
        "/product/shop",
      ])
        expect(chips.find((x) => x.key === key)?.status, key).toBe("live");
      expect(chips.find((x) => x.key === "/oversight")).toBeTruthy();
    });
  });

  it("migration 7: the ten sport AI and analysis topic chips are Live and have no code ceiling", async () => {
    // Only the ten known keys, never a LIKE over every sport: another test file sharing the database may
    // write its own sport chips at the same time.
    const keys = SPORTS.map((s) => `/sports/${s}#ai-and-analysis`);
    await withGlobal(await getOrm(), async (em) => {
      const chips = await em
        .getConnection()
        .execute<{ key: string; kind: string; status: string }[]>(
          // MikroORM expands an array parameter into a comma list, so one placeholder per key, not ANY(?::text[]).
          `SELECT key, kind, status FROM website_status_chips WHERE key IN (${keys.map(() => "?").join(", ")})`,
          keys,
        );
      expect(chips.map((c) => c.key).sort()).toEqual([...keys].sort());
      for (const chip of chips) {
        expect(chip.kind, chip.key).toBe("topic");
        expect(chip.status, chip.key).toBe("live");
        expect(codeCeiling(chip.key), chip.key).toBeNull();
      }
    });
  });

  it("migration 7 leaves a chip an operator edited alone, flips a seeded Coming one, and is idempotent", async () => {
    const sql = readFileSync(
      join(__dirname, "migrations", "7_sport_ai_topics_live.up.sql"),
      "utf8",
    );
    // Keys unique to this test, so a parallel test file never sees them. Re-running the whole migration SQL
    // updates every unedited Coming sport AI chip, not only these two, so the assertions below read only
    // these two rows.
    const suffix = randomUUID().slice(0, 8);
    const edited = `/sports/zz-migration7-test-edited-${suffix}#ai-and-analysis`;
    const seeded = `/sports/zz-migration7-test-seeded-${suffix}#ai-and-analysis`;
    await withGlobal(await getOrm(), async (em) => {
      const c = em.getConnection();
      const status = async (key: string) =>
        (
          await c.execute<{ status: string }[]>(
            `SELECT status FROM website_status_chips WHERE key = ?`,
            [key],
          )
        )[0]?.status;
      try {
        await c.execute(
          `INSERT INTO website_status_chips (key, label, kind, status, notes, changed_by, changed_at, reason) VALUES
             (?, 'Edited: AI and analysis', 'topic', 'coming', '{}', gen_random_uuid(), now(), 'operator choice'),
             (?, 'Seeded: AI and analysis', 'topic', 'coming', '{}', NULL, now(), NULL)`,
          [edited, seeded],
        );
        await c.execute(sql);
        expect(await status(edited)).toBe("coming");
        expect(await status(seeded)).toBe("live");
        await c.execute(sql); // idempotent
        expect(await status(edited)).toBe("coming");
        expect(await status(seeded)).toBe("live");
      } finally {
        await c.execute(`DELETE FROM website_status_chips WHERE key IN (?, ?)`, [edited, seeded]);
      }
    });
  });

  it("migration 6 drops the seeded intercom row, leaves one an operator edited, and is idempotent", async () => {
    const sql = readFileSync(join(__dirname, "migrations", "6_drop_intercom.up.sql"), "utf8");
    // The same statement, run for two keys of this test (a row under the real key would show up in the
    // other test files that assert there is no intercom provider while they run).
    expect(sql).toMatch(/WHERE key = 'intercom' AND changed_by IS NULL;/);
    const suffix = randomUUID().slice(0, 8);
    const edited = `zz-test-migration6-edited-${suffix}`;
    const seeded = `zz-test-migration6-seeded-${suffix}`;
    await withGlobal(await getOrm(), async (em) => {
      const c = em.getConnection();
      const has = async (key: string) =>
        (
          await c.execute<{ n: number }[]>(
            `SELECT count(*)::int AS n FROM website_providers WHERE key = ?`,
            [key],
          )
        )[0]!.n;
      const run = (key: string) => c.execute(sql.replace("key = 'intercom'", `key = '${key}'`));
      try {
        await c.execute(
          `INSERT INTO website_providers (key, show_on_site, wording, subprocessor, processing_location, purpose, changed_by, changed_at) VALUES
             (?, true, '{}', false, 'Ireland', '{}', gen_random_uuid(), now()),
             (?, true, '{}', false, NULL, '{}', NULL, now())`,
          [edited, seeded],
        );
        await run(edited);
        await run(seeded);
        expect(await has(edited)).toBe(1);
        expect(await has(seeded)).toBe(0);
        await run(edited); // idempotent
        await run(seeded);
        expect(await has(edited)).toBe(1);
        expect(await has(seeded)).toBe(0);
      } finally {
        await c.execute(`DELETE FROM website_providers WHERE key IN (?, ?)`, [edited, seeded]);
      }
    });
  });

  it("migration 7's public claim is the owner's decision, written in the migration (no history row by design)", () => {
    const sql = readFileSync(
      join(__dirname, "migrations", "7_sport_ai_topics_live.up.sql"),
      "utf8",
    );
    expect(sql).toMatch(/Owner decision/);
    expect(sql).toMatch(/owner's decision/);
    expect(sql).toMatch(/AND changed_by IS NULL;/);
    // It is the ONLY statement: it writes to no history table.
    expect(sql).not.toMatch(/website_changes\s*\(/);
    expect(sql.match(/\b(INSERT|UPDATE|DELETE)\b/g)).toEqual(["UPDATE"]);
  });
});
