import { describe, expect, it } from "vitest";

import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { getOrm } from "./orm";

const GLOBAL = [
  "crm_leads",
  "known_tenants",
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
});
