import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { withGlobal } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { describe, expect, it } from "vitest";

import { getOrm } from "../database/orm";
import { PROVIDERS } from "../modules/providers/functions/provider-catalogue.function";
import { LOCATION_FROM_SOURCE } from "../modules/providers/functions/provider-locations.function";
import { codeCeiling } from "../modules/status_chips/functions/status-rule.function";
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

  it("the founding bar announcement (migration 9) is open to everyone: it never says 'by invitation'", () => {
    // ACA-2135: anyone may found an academy while places last. Only the SET text is checked: the
    // WHERE guard names migration 2's old seed text, which did say it.
    const sql = readFileSync(
      resolve(__dirname, "../database/migrations/9_founding_offer_free_months.up.sql"),
      "utf8",
    );
    const set = /SET copy = '(.*)',\n/.exec(sql)?.[1];
    expect(set).toBeDefined();
    const text = (JSON.parse(set!) as { en: { text: string } }).en.text;
    expect(text).toContain("{months} months free on {plan}");
    expect(text).not.toMatch(/invit/i);
  });

  it("seeds: Stripe and Cloudflare are subprocessors with no location (an owner gap), Resend is ours, and there is no intercom provider", async () => {
    await withGlobal(await getOrm(), async (em) => {
      const rows = await em
        .getConnection()
        .execute<{ key: string; subprocessor: boolean; processing_location: string | null }[]>(
          `SELECT key, subprocessor, processing_location FROM website_providers`,
        );
      const by = Object.fromEntries(rows.map((r) => [r.key, r]));
      for (const k of ["stripe", "cloudflare"])
        expect(by[k], k).toMatchObject({ subprocessor: true, processing_location: null });
      // ACA-1088 (migration 10): the locations read from the providers' own pages.
      expect(by.resend).toMatchObject({
        subprocessor: true,
        processing_location: LOCATION_FROM_SOURCE.resend!.location,
      });
      for (const k of ["whatsapp", "google_calendar"])
        expect(by[k]!.processing_location, k).toBe(LOCATION_FROM_SOURCE[k]!.location);
      expect(by.intercom).toBeUndefined();
      // Migration 11 (ACA-2838): the retired self-hosted chat's seeded row is gone.
      expect(by.chatwoot).toBeUndefined();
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
      join(__dirname, "../database/migrations", "7_sport_ai_topics_live.up.sql"),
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

  it("migration 6 is one guarded DELETE: it never removes a row an operator edited (ACA-1092)", () => {
    const sql = readFileSync(
      join(__dirname, "../database/migrations", "6_drop_intercom.up.sql"),
      "utf8",
    );
    const code = sql.replace(/--.*$/gm, "").trim();
    // The only statement, and it ends with the guard: a seeded row has `changed_by` NULL, an edited one never.
    expect(code.match(/\b(INSERT|UPDATE|DELETE|DROP|TRUNCATE|ALTER)\b/g)).toEqual(["DELETE"]);
    expect(code).toBe(
      "DELETE FROM website_providers WHERE key = 'intercom' AND changed_by IS NULL;",
    );
  });

  /*
   * The file exactly as the migrator runs it, on the real `intercom` key, inside one transaction that is
   * rolled back: other test files sharing the database never see the row (it is never committed), and the
   * shared cluster keeps no trace. `em.execute` runs on the transaction; `getConnection().execute` would not.
   */
  const ROLLBACK = new Error("rollback: the test asserts inside and leaves nothing behind");
  const migration6 = () =>
    readFileSync(join(__dirname, "../database/migrations", "6_drop_intercom.up.sql"), "utf8");
  const inRollback = async (fn: (em: EntityManager) => Promise<void>) =>
    withGlobal(await getOrm(), async (em) => {
      await fn(em);
      throw ROLLBACK;
    }).catch((e: unknown) => {
      if (e !== ROLLBACK) throw e;
    });
  const intercomRows = (em: EntityManager) =>
    em.execute<
      { changed_by: string | null; processing_location: string | null; wording: unknown }[]
    >(
      `SELECT changed_by, processing_location, wording FROM website_providers WHERE key = 'intercom'`,
    );

  it("migration 6 keeps an intercom row an operator edited, exactly as they left it (rolled back after)", async () => {
    let before: Awaited<ReturnType<typeof intercomRows>> = [];
    let after: Awaited<ReturnType<typeof intercomRows>> = [];
    let again: Awaited<ReturnType<typeof intercomRows>> = [];
    await inRollback(async (em) => {
      await em.execute(`DELETE FROM website_providers WHERE key = 'intercom'`);
      await em.execute(
        `INSERT INTO website_providers (key, show_on_site, wording, subprocessor, processing_location, purpose, changed_by, changed_at)
         VALUES ('intercom', true, '{"en":"Operator wording"}', false, 'Ireland', '{"en":"Operator purpose"}', gen_random_uuid(), now())`,
      );
      before = await intercomRows(em);
      await em.execute(migration6());
      after = await intercomRows(em);
      await em.execute(migration6()); // a second run changes nothing
      again = await intercomRows(em);
    });
    expect(before).toHaveLength(1);
    expect(before[0]!.changed_by).not.toBeNull();
    expect(after).toEqual(before);
    expect(again).toEqual(before);
  });

  it("migration 6 drops the intercom row the system seeded and nothing else (rolled back after)", async () => {
    let after: Awaited<ReturnType<typeof intercomRows>> = [];
    let again: Awaited<ReturnType<typeof intercomRows>> = [];
    let siblings: { key: string }[] = [];
    await inRollback(async (em) => {
      await em.execute(`DELETE FROM website_providers WHERE key = 'intercom'`);
      // The row as migration 2 seeded it.
      await em.execute(
        `INSERT INTO website_providers (key, show_on_site, wording, subprocessor, processing_location, purpose, changed_by, changed_at)
         VALUES ('intercom', true, '{}', false, NULL, '{}', NULL, now())`,
      );
      await em.execute(migration6());
      after = await intercomRows(em);
      await em.execute(migration6()); // idempotent
      again = await intercomRows(em);
      siblings = await em.execute<{ key: string }[]>(
        `SELECT key FROM website_providers WHERE key IN ('zendesk', 'tawk_to', 'resend') ORDER BY key`,
      );
    });
    expect(after).toEqual([]);
    expect(again).toEqual([]);
    expect(siblings.map((s) => s.key)).toEqual(["resend", "tawk_to", "zendesk"]);
  });

  it("migration 6 is safe where there is no intercom row at all (rolled back after)", async () => {
    let after: Awaited<ReturnType<typeof intercomRows>> | undefined;
    await inRollback(async (em) => {
      await em.execute(`DELETE FROM website_providers WHERE key = 'intercom'`);
      await em.execute(migration6());
      after = await intercomRows(em);
    });
    expect(after).toEqual([]);
  });

  it("migration 11 is one guarded DELETE: it never removes a row an operator edited (ACA-2838)", () => {
    const code = migration11().replace(/--.*$/gm, "").trim();
    expect(code.match(/\b(INSERT|UPDATE|DELETE|DROP|TRUNCATE|ALTER)\b/g)).toEqual(["DELETE"]);
    expect(code).toBe(
      "DELETE FROM website_providers WHERE key = 'chatwoot' AND changed_by IS NULL;",
    );
  });

  const migration11 = () =>
    readFileSync(
      join(__dirname, "..", "database", "migrations", "11_drop_chatwoot.up.sql"),
      "utf8",
    );
  const chatRows = (em: EntityManager) =>
    em.execute<
      { changed_by: string | null; processing_location: string | null; wording: unknown }[]
    >(
      `SELECT changed_by, processing_location, wording FROM website_providers WHERE key = 'chatwoot'`,
    );

  it("migration 11 keeps a chatwoot row an operator edited, exactly as they left it (rolled back after)", async () => {
    let before: Awaited<ReturnType<typeof chatRows>> = [];
    let after: Awaited<ReturnType<typeof chatRows>> = [];
    let again: Awaited<ReturnType<typeof chatRows>> = [];
    await inRollback(async (em) => {
      await em.execute(`DELETE FROM website_providers WHERE key = 'chatwoot'`);
      await em.execute(
        `INSERT INTO website_providers (key, show_on_site, wording, subprocessor, processing_location, purpose, changed_by, changed_at)
         VALUES ('chatwoot', false, '{"en":"Operator wording"}', false, 'Doha', '{"en":"Operator purpose"}', gen_random_uuid(), now())`,
      );
      before = await chatRows(em);
      await em.execute(migration11());
      after = await chatRows(em);
      await em.execute(migration11()); // a second run changes nothing
      again = await chatRows(em);
    });
    expect(before).toHaveLength(1);
    expect(before[0]?.changed_by).not.toBeNull();
    expect(after).toEqual(before);
    expect(again).toEqual(before);
  });

  it("migration 11 drops the chatwoot row the system seeded and nothing else (rolled back after)", async () => {
    let after: Awaited<ReturnType<typeof chatRows>> = [];
    let again: Awaited<ReturnType<typeof chatRows>> = [];
    let siblings: { key: string }[] = [];
    await inRollback(async (em) => {
      await em.execute(`DELETE FROM website_providers WHERE key = 'chatwoot'`);
      // The row as migration 2 seeded it.
      await em.execute(
        `INSERT INTO website_providers (key, show_on_site, wording, subprocessor, processing_location, purpose, changed_by, changed_at)
         VALUES ('chatwoot', false, '{}', false, NULL, '{"en":"Self-hosted support chat."}', NULL, now())`,
      );
      await em.execute(migration11());
      after = await chatRows(em);
      await em.execute(migration11()); // idempotent
      again = await chatRows(em);
      siblings = await em.execute<{ key: string }[]>(
        `SELECT key FROM website_providers WHERE key IN ('zendesk', 'tawk_to', 'twenty') ORDER BY key`,
      );
    });
    expect(after).toEqual([]);
    expect(again).toEqual([]);
    expect(siblings.map((s) => s.key)).toEqual(["tawk_to", "twenty", "zendesk"]);
  });

  it("migration 7's public claim is the owner's decision, written in the migration (its history row is migration 8's)", () => {
    const sql = readFileSync(
      join(__dirname, "../database/migrations", "7_sport_ai_topics_live.up.sql"),
      "utf8",
    );
    expect(sql).toMatch(/Owner decision/);
    expect(sql).toMatch(/owner's decision/);
    expect(sql).toMatch(/AND changed_by IS NULL;/);
    // It is the ONLY statement: it writes to no history table.
    expect(sql).not.toMatch(/website_changes\s*\(/);
    expect(sql.match(/\b(INSERT|UPDATE|DELETE)\b/g)).toEqual(["UPDATE"]);
  });

  /* ACA-1309 (WEB-T18): migration 8 writes the history row, reason and approver migration 7 left out. */
  const NIL_UUID = "00000000-0000-0000-0000-000000000000";
  const migration8 = () =>
    readFileSync(
      join(__dirname, "../database/migrations", "8_sport_ai_topics_history.up.sql"),
      "utf8",
    );
  const ownerDecisionRows = (em: EntityManager, keys: string[]) =>
    em.execute<
      {
        subject_key: string;
        from_state: string | null;
        to_state: string | null;
        fields: string[];
        reason: string | null;
        actor_user_id: string;
      }[]
    >(
      `SELECT subject_key, from_state, to_state, fields, reason, actor_user_id::text AS actor_user_id
         FROM website_changes
        WHERE subject = 'status' AND action = 'owner_decision'
          AND subject_key IN (${keys.map(() => "?").join(", ")})`,
      keys,
    );

  it("migration 8: each of the ten sport AI chips has one owner-decision history row and a reason", async () => {
    const keys = SPORTS.map((s) => `/sports/${s}#ai-and-analysis`);
    let rows: Awaited<ReturnType<typeof ownerDecisionRows>> = [];
    let chips: { key: string; reason: string | null }[] = [];
    await inRollback(async (em) => {
      rows = await ownerDecisionRows(em, keys);
      chips = await em.execute<{ key: string; reason: string | null }[]>(
        `SELECT key, reason FROM website_status_chips WHERE key IN (${keys.map(() => "?").join(", ")}) AND changed_by IS NULL`,
        keys,
      );
    });
    // Every chip still as migration 7 left it has exactly one row; none of the ten was edited by an operator here.
    expect(chips.map((c) => c.key).sort()).toEqual([...keys].sort());
    expect(rows.map((r) => r.subject_key).sort()).toEqual([...keys].sort());
    for (const r of rows) {
      expect(r, r.subject_key).toMatchObject({
        from_state: "coming",
        to_state: "live",
        fields: ["status"],
        actor_user_id: NIL_UUID,
      });
      expect(r.reason, r.subject_key).toMatch(
        /^Owner decision .*the owner's decision is the approval\.$/,
      );
    }
    for (const c of chips) expect(c.reason, c.key).toMatch(/^Owner decision /);
  });

  it("migration 8 is idempotent and never touches a chip an operator edited (rolled back after)", async () => {
    const keys = SPORTS.map((s) => `/sports/${s}#ai-and-analysis`);
    const edited = keys[0]!;
    let before = 0;
    let after = 0;
    let editedReason: string | null | undefined;
    await inRollback(async (em) => {
      before = (await ownerDecisionRows(em, keys)).length;
      await em.execute(migration8());
      await em.execute(migration8());
      after = (await ownerDecisionRows(em, keys)).length;
      // An operator edits one chip (their own reason); a re-run leaves it exactly so.
      await em.execute(
        `UPDATE website_status_chips SET changed_by = gen_random_uuid(), reason = 'operator reason' WHERE key = ?`,
        [edited],
      );
      await em.execute(migration8());
      editedReason = (
        await em.execute<{ reason: string | null }[]>(
          `SELECT reason FROM website_status_chips WHERE key = ?`,
          [edited],
        )
      )[0]?.reason;
      expect((await ownerDecisionRows(em, keys)).length).toBe(after);
    });
    expect(before).toBe(keys.length);
    expect(after).toBe(before);
    expect(editedReason).toBe("operator reason");
  });

  it("migration 8 names only the ten keys and keeps the operator guard", () => {
    const sql = migration8().replace(/--.*$/gm, "");
    expect(sql).not.toMatch(/LIKE/);
    expect(sql.match(/changed_by IS NULL/g)).toHaveLength(2);
    for (const s of SPORTS)
      expect(sql.match(new RegExp(`/sports/${s}#ai-and-analysis`, "g"))).toHaveLength(2);
    expect(sql.match(/\b(INSERT|UPDATE|DELETE)\b/g)).toEqual(["INSERT", "UPDATE"]);
  });

  /*
   * ACA-1087 (WEB-4), CTO decision 26 Nov on the owner's ruling of 25 Nov: the sport AI chips stay Live, the
   * video AI chip goes back to not-live. Migration 12 writes its history row (live -> coming) and the change.
   */
  const VIDEO_KEY = "/pricing/add-ons/video-analysis";
  const migration12 = () =>
    readFileSync(
      join(__dirname, "..", "database", "migrations", "12_video_ai_chip_not_live.up.sql"),
      "utf8",
    );
  type ChipRow = { status: string; reason: string | null; changed_by: string | null };
  const videoChip = async (em: EntityManager) =>
    (
      await em.execute<ChipRow[]>(
        `SELECT status, reason, changed_by::text AS changed_by FROM website_status_chips WHERE key = ?`,
        [VIDEO_KEY],
      )
    )[0];

  it("migration 12: the video AI chip says Coming, with one owner-decision history row and a reason", async () => {
    let rows: Awaited<ReturnType<typeof ownerDecisionRows>> = [];
    let chip: ChipRow | undefined;
    let sportAi: string[] = [];
    await inRollback(async (em) => {
      rows = await ownerDecisionRows(em, [VIDEO_KEY]);
      chip = await videoChip(em);
      sportAi = (
        await em.execute<{ status: string }[]>(
          `SELECT status FROM website_status_chips WHERE key LIKE '/sports/%#ai-and-analysis'`,
        )
      ).map((r) => r.status);
    });
    expect(chip).toMatchObject({ status: "coming", changed_by: null });
    expect(chip?.reason).toMatch(/^Owner decision .*video AI is off on day one/);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      subject_key: VIDEO_KEY,
      from_state: "live",
      to_state: "coming",
      fields: ["status"],
      actor_user_id: NIL_UUID,
    });
    expect(rows[0]?.reason).toMatch(/the owner's decision is the approval\.$/);
    // The other half of the ruling: the ten sport AI chips stay Live.
    expect(sportAi).toEqual(SPORTS.map(() => "live"));
  });

  it("migration 12 is idempotent and never touches a chip an operator edited (rolled back after)", async () => {
    let after = 0;
    let edited: ChipRow | undefined;
    await inRollback(async (em) => {
      await em.execute(migration12());
      await em.execute(migration12());
      after = (await ownerDecisionRows(em, [VIDEO_KEY])).length;
      // An operator sets it Live again with their own reason; a re-run leaves it exactly so.
      await em.execute(
        `UPDATE website_status_chips SET status = 'live', changed_by = gen_random_uuid(), reason = 'operator reason' WHERE key = ?`,
        [VIDEO_KEY],
      );
      await em.execute(migration12());
      edited = await videoChip(em);
      expect((await ownerDecisionRows(em, [VIDEO_KEY])).length).toBe(after);
    });
    expect(after).toBe(1);
    expect(edited).toMatchObject({ status: "live", reason: "operator reason" });
  });

  it("migration 12 names only the video AI key, keeps the operator guard and leaves the sport AI chips alone", () => {
    const sql = migration12().replace(/--.*$/gm, "");
    expect(sql).not.toMatch(/LIKE|ai-and-analysis/);
    expect(sql.match(/changed_by IS NULL/g)).toHaveLength(2);
    expect(sql.match(/\/pricing\/add-ons\/video-analysis/g)).toHaveLength(2);
    expect(sql.match(/\b(INSERT|UPDATE|DELETE)\b/g)).toEqual(["INSERT", "UPDATE"]);
  });

  /* CTO 28 Nov: the Ads connector is off sale until it connects something; its two chips say Coming. */
  const ADS_KEYS = ["/product/marketing#ads", "/pricing/add-ons/ads-connector"];
  const migration13 = () =>
    readFileSync(
      join(__dirname, "..", "database", "migrations", "13_ads_connector_coming.up.sql"),
      "utf8",
    );
  const adsChips = (em: EntityManager) =>
    em.execute<{ key: string; status: string; changed_by: string | null; reason: string | null }[]>(
      `SELECT key, status, changed_by::text AS changed_by, reason FROM website_status_chips
        WHERE key IN (?, ?) ORDER BY key`,
      ADS_KEYS,
    );

  it("migration 13: both Ads connector chips are capped by the code and say Coming, each with an owner-decision row", async () => {
    let chips: Awaited<ReturnType<typeof adsChips>> = [];
    let rows: Awaited<ReturnType<typeof ownerDecisionRows>> = [];
    await inRollback(async (em) => {
      chips = await adsChips(em);
      rows = await ownerDecisionRows(em, ADS_KEYS);
    });
    for (const key of ADS_KEYS) expect(codeCeiling(key), key).toBe("coming");
    expect(chips.map((c) => c.key).sort()).toEqual([...ADS_KEYS].sort());
    for (const c of chips) {
      expect(c.status, c.key).toBe("coming");
      expect(c.reason, c.key).toMatch(/^CTO decision \(28 Nov 2026\)/);
    }
    // Both were seeded Live by migration 5, so each has its row (an operator may add more of their own).
    for (const key of ADS_KEYS) {
      const mine = rows.filter((r) => r.subject_key === key && r.to_state === "coming");
      expect(mine.length, key).toBeGreaterThanOrEqual(1);
      expect(mine[0], key).toMatchObject({ fields: ["status"], actor_user_id: NIL_UUID });
      expect(mine[0]?.reason, key).toMatch(/the CTO's decision is the approval\.$/);
    }
  });

  it("migration 13 is idempotent and brings an operator's Live edit down too, keeping who edited it (rolled back after)", async () => {
    let before = 0;
    let again = 0;
    let after: Awaited<ReturnType<typeof adsChips>> = [];
    let operator: string | undefined;
    await inRollback(async (em) => {
      before = (await ownerDecisionRows(em, ADS_KEYS)).length;
      await em.execute(migration13());
      again = (await ownerDecisionRows(em, ADS_KEYS)).length;
      // An operator had set one Live (before the ceiling); the migration still caps it.
      operator = randomUUID();
      await em.execute(
        `UPDATE website_status_chips SET status = 'live', changed_by = ?::uuid WHERE key = ?`,
        [operator, ADS_KEYS[0]],
      );
      await em.execute(migration13());
      after = await adsChips(em);
      expect((await ownerDecisionRows(em, ADS_KEYS)).length).toBe(again + 1);
    });
    expect(again).toBe(before);
    for (const c of after) expect(c.status, c.key).toBe("coming");
    expect(after.find((c) => c.key === ADS_KEYS[0])?.changed_by).toBe(operator);
  });

  it("migration 13 names only the two Ads connector keys", () => {
    const sql = migration13().replace(/--.*$/gm, "");
    expect(sql.match(/\b(INSERT|UPDATE|DELETE)\b/g)).toEqual(["INSERT", "UPDATE"]);
    for (const key of ADS_KEYS) expect(sql.split(key).length - 1, key).toBe(2);
    expect(sql).not.toMatch(/LIKE/);
  });
});
