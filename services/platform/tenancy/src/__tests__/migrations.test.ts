import { describe, expect, it } from "vitest";

import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { WORKFLOW_GLOBAL_TABLES } from "@academorix/workflows";
import { getOrm } from "../database/orm";

describe("tenancy migrations", () => {
  it("every tenant-owned table has RLS enabled + forced with a tenant policy", async () => {
    const s = await rlsState(await getOrm());
    for (const t of [
      "business_entities",
      "scope_configs",
      "scopes",
      "structure_seasons",
      "structure_teams",
      "structure_staff",
      "structure_regions",
      "structure_nodes",
      "structure_registration_windows",
      "structure_age_rules",
      "scope_settings",
      "tenant_plans",
      "custom_domains",
      "tenant_subscriptions",
      "ai_credit_top_ups",
      "video_top_ups",
      "video_top_up_spends",
      "staff_assignments",
      "staff_transfers",
      // staff official photos (2026-11-14, migration 44)
      "staff_official_photos",
      // reuse consents (ACA-1473, migration 67)
      "staff_photo_reuse_consents",
      // self-service requirements (ACA-2165, migration 49)
      "agreement_acceptances",
      "requirement_items",
      "requirement_reviews",
      "org_site_hubs",
      "tenant_add_ons",
      // Ops stacking exceptions per academy (ACA-2492, migration 73)
      "add_on_stacking_exceptions",
      "academy_rollups",
      "rollup_concerns",
      "policy_drafts",
      "policy_versions",
      "reply_to_verifications",
      "workflow_runs",
      "workflow_steps",
      "workflow_outbox",
      // queued jobs' input (ACA-2467, migration 66)
      "job_inputs",
    ])
      expect(s.get(t)).toMatchObject({
        enabled: true,
        forced: true,
        has_policy: true,
        has_tenant_id: true,
      });
  });

  it("global-by-design tables are exactly the known list", async () => {
    const s = await rlsState(await getOrm());
    const global = [...s.values()]
      .filter((t) => !t.enabled)
      .map((t) => t.table)
      .sort();
    // custom_domain_index: hostname → tenant routing data only (rows 20.15 / 20.27).
    // staff_transfer_schedule: tenant ids + due dates for the sweep (row 2.13).
    // staff_photo_purge_schedule: tenant ids + due dates for the staff photo purge (2026-11-14).
    // staff_photo_erased_users: erased accounts' user ids only, so no staff photo is added for one
    // after its erasure (SP-3, ACA-1142; staff-photos.ts).
    // academy_invites: operator-issued sign-up codes (SHA-256 only; academy-invites.ts).
    // tenant_erasure_receipts: one row per (academy, service) with counts — must outlive the
    // tenant-owned rows tenancy's own erasure deletes (tenancy/erasure.ts).
    // demo_seed_runs: operator tooling (run ids, counts, short error text), no tenant data
    // (tenancy/demo-run-store.ts); the full wipe keeps it (purge-all.ts keepGlobal).
    // founding_offer_grants: who holds a founding offer place (L13): offer key, academy public id,
    // invite id, granter's user id; global so the cap of 10 is counted across academies under one
    // advisory lock (founding-grants.ts). Read and written by tenancy only, code-enforced.
    // authorities / realm_hosts / realm_sign_in_profiles: sign-in by realm (realms.ts). An
    // authority is not a tenant; hosts are routing data read before anyone signs in; profiles
    // belong to an organization or an authority. Every read is filtered on a realm the caller
    // administers, or is the presentation-safe sign-in context (realms.test.ts).
    // starter_policy_versions: Academorix's own starter policy wording, drafts and approved versions
    // (move 6; starter-policies.ts only, behind the Support Service's operator gate): no tenant.
    // organization_ownership_transfers: an organization's ownership offers (ACA-2774, migration 76),
    // global like account_members; every read filters on an organization the caller belongs to.
    expect(global).toEqual(
      [
        "academy_invites",
        "account_members",
        "accounts",
        "authorities",
        "realm_hosts",
        "realm_sign_in_profiles",
        "custom_domain_index",
        "demo_seed_runs",
        "founding_offer_grants",
        "organization_ownership_transfers",
        "staff_photo_erased_users",
        "staff_photo_purge_schedule",
        "staff_transfer_schedule",
        "starter_policy_versions",
        "tenant_erasure_receipts",
        "tenants",
        // workflow_queue: run ids, step names and times only (BL 14.15, @academorix/workflows).
        ...WORKFLOW_GLOBAL_TABLES,
      ].sort(),
    );
  });

  it("entities and migrations agree", async () => {
    expect(await schemaDrift(await getOrm())).toBe("");
  });
});
