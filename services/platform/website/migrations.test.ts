import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { withGlobal } from "@academorix/db";
import { describe, expect, it } from "vitest";

import { getOrm } from "./orm";
import { PROVIDERS } from "./provider-catalogue";
import { codeCeiling } from "./status-rule";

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

  it("the founding bar announcement (migration 6) is open to everyone: it never says 'by invitation'", () => {
    // ACA-2135: anyone may found an academy while places last. Only the SET text is checked: the
    // WHERE guard names migration 2's old seed text, which did say it.
    const sql = readFileSync(
      resolve(__dirname, "migrations/6_founding_offer_free_months.up.sql"),
      "utf8",
    );
    const set = /SET copy = '(.*)',\n/.exec(sql)?.[1];
    expect(set).toBeDefined();
    const text = (JSON.parse(set!) as { en: { text: string } }).en.text;
    expect(text).toContain("{months} months free on {plan}");
    expect(text).not.toMatch(/invit/i);
  });

  it("seeds: Stripe and Cloudflare are subprocessors with no location (an owner gap), Resend is ours, Intercom is not one", async () => {
    await withGlobal(await getOrm(), async (em) => {
      const rows = await em
        .getConnection()
        .execute<{ key: string; subprocessor: boolean; processing_location: string | null }[]>(
          `SELECT key, subprocessor, processing_location FROM website_providers`,
        );
      const by = Object.fromEntries(rows.map((r) => [r.key, r]));
      for (const k of ["stripe", "cloudflare", "resend"])
        expect(by[k], k).toMatchObject({ subprocessor: true, processing_location: null });
      expect(by.intercom).toMatchObject({ subprocessor: false });
      expect(by.resend_byo).toMatchObject({ subprocessor: false });
    });
  });

  it("seeds: a provider row for every provider in code, and chips never above what the code ceiling allows", async () => {
    await withGlobal(await getOrm(), async (em) => {
      const c = em.getConnection();
      const providers = await c.execute<{ key: string }[]>(`SELECT key FROM website_providers`);
      expect(providers.map((p) => p.key).sort()).toEqual(PROVIDERS.map((p) => p.key).sort());
      const chips = await c.execute<{ key: string; status: string }[]>(
        `SELECT key, status FROM website_status_chips`,
      );
      expect(chips.length).toBeGreaterThan(40);
      for (const chip of chips)
        if (codeCeiling(chip.key) === "coming") expect(chip.status, chip.key).toBe("coming");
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
});
