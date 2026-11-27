import { describe, expect, it } from "vitest";

import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { getOrm } from "./orm";

const GLOBAL = ["crm_leads", "known_tenants", "short_link_codes", "website_leads"];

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
      "contact_imports",
      "consent_confirmations",
      // queued jobs' input (ACA-2467, migration 16)
      "job_inputs",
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
