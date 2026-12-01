import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import { getOrm } from "../database/orm";

const GLOBAL = [
  "crm_leads",
  "known_tenants",
  "meta_ad_oauth_states",
  "short_link_codes",
  "site_connect_requests",
  "site_language_reads",
  "site_policy_templates",
  "site_schedule_due",
  "site_template_versions",
  "site_templates",
  "site_word_keys",
  "site_word_versions",
  "site_words",
  "website_leads",
];

describe("marketing migrations", () => {
  it("every tenant-owned table has RLS enabled + forced with a tenant policy", async () => {
    const s = await rlsState(await getOrm());
    const tenantOwned = [
      "marketing_settings",
      "meta_ad_connections",
      "boosts",
      "audiences",
      "templates",
      "campaigns",
      "consent_records",
      "sends",
      "automations",
      "automation_enrolments",
      "campaign_conversions",
      "short_links",
      "short_link_scans",
      "site_documents",
      "site_live_documents",
      "referral_codes",
      "referrals",
      "contact_imports",
      "consent_confirmations",
      "site_word_overrides",
      "site_template_uses",
      "site_policy_versions",
      "site_trial_terms",
      "site_team_switches",
      "site_team_staged",
      "site_post_checks",
      "site_images",
      "site_image_consents",
      "site_versions",
      "site_form_settings",
      "site_form_requests",
      "site_assistant_drafts",
      "site_publish_schedules",
      "site_news_posts",
      "site_widget_keys",
      "site_widget_counts",
      "site_widgets",
      "site_coach_asks",
      "site_coach_profiles",
      "site_quote_asks",
      "site_downloads",
      "site_branded_apps",
      "site_demo_marks",
      "site_staff_declarations",
      "site_preview_grants",
      // queued jobs' input (ACA-2467, migration 45)
      "job_inputs",
      // website visibility (migration 48)
      "site_visibility",
    ];
    for (const t of tenantOwned)
      expect(s.get(t), t).toMatchObject({
        enabled: true,
        forced: true,
        has_policy: true,
        has_tenant_id: true,
      });
    // template_versions is tenant-isolated via template_id FK (no direct tenant_id column)
    expect(s.get("template_versions"), "template_versions").toMatchObject({
      enabled: true,
      forced: true,
      has_policy: true,
    });
  });

  it("the global-by-design tables are exactly the known list", async () => {
    const s = await rlsState(await getOrm());
    expect(
      [...s.values()]
        .filter((t) => !t.enabled)
        .map((t) => t.table)
        .sort(),
    ).toEqual(GLOBAL);
  });

  it("entities and migrations agree", async () => {
    expect(await schemaDrift(await getOrm())).toBe("");
  });

  it("deleting a retired phrase's key keeps an academy's own wording of it (F64)", async () => {
    const orm = await getOrm();
    const tenant = newPublicId("tenant");
    const key = `retired.test${randomUUID().replaceAll("-", "").slice(0, 8)}`;
    await withGlobal(orm, (em) =>
      em.execute(
        `INSERT INTO site_word_keys (key, area, kind, used_in, places, max_en, max_ar, max_ru, created_version)
         VALUES (?, 'general', 'label', '{}', '{}', 40, 80, 80, 1)`,
        [key],
      ),
    );
    await withTenant(orm, { tenantID: tenant }, (em) =>
      em.execute(
        `INSERT INTO site_word_overrides (tenant_id, key, locale, text, live_text, updated_by, updated_at)
         VALUES (?::uuid, ?, 'en', 'Our own words', 'Our own words', ?::uuid, now())`,
        [fromPublicId("tenant", tenant), key, randomUUID()],
      ),
    );
    await withGlobal(orm, (em) => em.execute(`DELETE FROM site_word_keys WHERE key = ?`, [key]));
    const left = await withTenant(orm, { tenantID: tenant }, (em) =>
      em.execute<{ text: string }[]>(`SELECT text FROM site_word_overrides WHERE key = ?`, [key]),
    );
    expect(left).toEqual([{ text: "Our own words" }]);
  });

  it("the database refuses a yes without its permission time and a trial price without a kind (follow-ups 6 9 12 14)", async () => {
    const orm = await getOrm();
    const tenant = newPublicId("tenant");
    const run = (sql: string, params: unknown[]) =>
      withTenant(orm, { tenantID: tenant }, (em) => em.execute(sql, params));
    const t = fromPublicId("tenant", tenant);
    await expect(
      run(
        `INSERT INTO site_quote_asks (tenant_id, id, guardian_id, quote, status, asked_by)
         VALUES (?::uuid, 'qas_checkcheck01', ?::uuid, 'Words', 'yes', ?::uuid)`,
        [t, randomUUID(), randomUUID()],
      ),
    ).rejects.toThrow(/site_quote_asks_yes_has_permission/);
    await expect(
      run(
        `INSERT INTO site_trial_terms (tenant_id, trial_price_minor, trial_currency, updated_by, updated_at)
         VALUES (?::uuid, 5000, 'AED', ?::uuid, now())`,
        [t, randomUUID()],
      ),
    ).rejects.toThrow(/site_trial_terms_check/);
  });

  it("a policy's content is bounded in size (follow-up 13)", async () => {
    const orm = await getOrm();
    const tenant = newPublicId("tenant");
    const big = JSON.stringify({ text: "x".repeat(1_100_000) });
    await expect(
      withTenant(orm, { tenantID: tenant }, (em) =>
        em.execute(
          `INSERT INTO site_policy_versions (tenant_id, kind, version, status, content, author_id, created_at, updated_at)
           VALUES (?::uuid, 'privacy', 1, 'draft', ?::jsonb, ?::uuid, now(), now())`,
          [fromPublicId("tenant", tenant), big, randomUUID()],
        ),
      ),
    ).rejects.toThrow(/content_check|check constraint/);
  });

  it("a boost keeps Meta's counts and review in range (migration 54)", async () => {
    const orm = await getOrm();
    const tenant = newPublicId("tenant");
    const t = fromPublicId("tenant", tenant);
    const insert = (extra: string, values: string) =>
      withTenant(orm, { tenantID: tenant }, (em) =>
        em.execute(
          `INSERT INTO boosts (tenant_id, id, name, state, starts_at, ends_at, meta, created_by,
             created_at, updated_at${extra})
           VALUES (?::uuid, ?::uuid, 'Open day', 'draft', now(), now() + interval '1 day',
             '{"headline":"Open day"}'::jsonb, ?::uuid, now(), now()${values})`,
          [t, randomUUID(), randomUUID()],
        ),
      );
    // The defaults: no reach yet, sign-ups not reported, no review.
    await insert("", "");
    const [row] = await withTenant(orm, { tenantID: tenant }, (em) =>
      em.execute<{ reach: string; sign_ups: string | null; meta_review: string | null }[]>(
        `SELECT reach::text AS reach, sign_ups::text AS sign_ups, meta_review FROM boosts`,
      ),
    );
    expect(row).toEqual({ reach: "0", sign_ups: null, meta_review: null });
    await expect(insert(", meta_review", ", 'maybe'")).rejects.toThrow(/boosts_meta_review_check/);
    await expect(insert(", reach", ", -1")).rejects.toThrow(/boosts_reach_check/);
    await expect(insert(", sign_ups", ", -1")).rejects.toThrow(/boosts_reach_check/);
    await expect(insert(", pause_reason", ", 'bored'")).rejects.toThrow(
      /boosts_pause_reason_check/,
    );
    await insert(", pause_reason, meta_review", ", 'consent_withdrawn', 'not_approved'");
  });

  it("an own boost approval needs a step-up reference, spent once (migration 55)", async () => {
    const orm = await getOrm();
    const tenant = newPublicId("tenant");
    const t = fromPublicId("tenant", tenant);
    const sender = randomUUID();
    const other = randomUUID();
    const ref = () => `sup_${randomUUID().replaceAll("-", "")}`;
    const insert = (approvedBy: string, stepUp: string | null) =>
      withTenant(orm, { tenantID: tenant }, (em) =>
        em.execute(
          `INSERT INTO boosts (tenant_id, id, name, state, starts_at, ends_at, meta, created_by,
             submitted_by, approved_by, approval_step_up, created_at, updated_at)
           VALUES (?::uuid, ?::uuid, 'Open day', 'launching', now(), now() + interval '1 day',
             '{"headline":"Open day"}'::jsonb, ?::uuid, ?::uuid, ?::uuid, ?, now(), now())`,
          [t, randomUUID(), sender, sender, approvedBy, stepUp],
        ),
      );
    // Another member: no reference needed. The sender: only with one.
    await insert(other, null);
    await expect(insert(sender, null)).rejects.toThrow(/boosts_two_person_check/);
    const once = ref();
    await insert(sender, once);
    // The same step-up can't approve a second boost; a malformed reference is refused.
    await expect(insert(sender, once)).rejects.toThrow(/boosts_approval_step_up_once/);
    await expect(insert(sender, "sup_not-a-hash")).rejects.toThrow(/boosts_approval_step_up_check/);
    // A reference without an approver is refused.
    await expect(
      withTenant(orm, { tenantID: tenant }, (em) =>
        em.execute(
          `INSERT INTO boosts (tenant_id, id, name, state, starts_at, ends_at, meta, created_by,
             approval_step_up, created_at, updated_at)
           VALUES (?::uuid, ?::uuid, 'Open day', 'draft', now(), now() + interval '1 day',
             '{"headline":"Open day"}'::jsonb, ?::uuid, ?, now(), now())`,
          [t, randomUUID(), sender, ref()],
        ),
      ),
    ).rejects.toThrow(/boosts_approval_step_up_check/);
  });

  it("a form request that is not pending cannot hold the family's details (F7)", async () => {
    const orm = await getOrm();
    const tenant = newPublicId("tenant");
    const t = fromPublicId("tenant", tenant);
    const id = randomUUID();
    const hex = () => randomUUID().replaceAll("-", "");
    await withTenant(orm, { tenantID: tenant }, (em) =>
      em.execute(
        `INSERT INTO site_form_requests (tenant_id, id, kind, status, locale, channel, details, choice,
           contact_masks, idem_hash, handle_hash, created_at, expires_at)
         VALUES (?::uuid, ?::uuid, 'trial', 'pending', 'en', 'email', '{"name":"Sara"}'::jsonb, '{}'::jsonb,
                 '{}'::jsonb, ?, ?, now(), now() + interval '1 day')`,
        [t, id, hex(), hex()],
      ),
    );
    // Handed over with the details still on the row: the database refuses.
    await expect(
      withTenant(orm, { tenantID: tenant }, (em) =>
        em.execute(`UPDATE site_form_requests SET status = 'sent' WHERE id = ?::uuid`, [id]),
      ),
    ).rejects.toThrow(/site_form_requests_no_details_when_done/);
    // An expired request is deleted, never marked: the status list has no such word.
    await expect(
      withTenant(orm, { tenantID: tenant }, (em) =>
        em.execute(
          `UPDATE site_form_requests SET status = 'expired', details = NULL WHERE id = ?::uuid`,
          [id],
        ),
      ),
    ).rejects.toThrow(/site_form_requests_status_check/);
    // Cleared in the same statement, it goes through (what site-forms.ts does on confirmation).
    await withTenant(orm, { tenantID: tenant }, (em) =>
      em.execute(
        `UPDATE site_form_requests SET status = 'sent', details = NULL WHERE id = ?::uuid`,
        [id],
      ),
    );
    await withTenant(orm, { tenantID: tenant }, (em) =>
      em.execute(`DELETE FROM site_form_requests WHERE id = ?::uuid`, [id]),
    );
  });
});
