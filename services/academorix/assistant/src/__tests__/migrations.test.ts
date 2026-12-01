import { readFileSync } from "node:fs";
import { join } from "node:path";

import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";

import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { getOrm } from "../database/orm";

const TENANT_TABLES = [
  "assistant_requests",
  "assistant_waitlist",
  "ai_drafts",
  "match_report_drafts",
  "assistant_story_drafts",
  "ai_feedback",
  "assistant_threads",
  "assistant_messages",
  "assistant_workflow_optins",
  "assistant_workflow_runs",
  "assistant_connector_grants",
  "assistant_approval_sets",
  "assistant_brief_schedules",
  "assistant_brief_runs",
  "assistant_connector_switches",
  "assistant_ai_policies",
  "assistant_saved_guides",
  "assistant_channel_providers",
  "assistant_channel_consents",
  "assistant_channel_links",
  "assistant_outside_approvals",
];

describe("assistant migrations", () => {
  it("every tenant-owned table has RLS enabled + forced with a tenant policy", async () => {
    const s = await rlsState(await getOrm());
    for (const t of TENANT_TABLES)
      expect({ table: t, ...s.get(t) }).toMatchObject({
        enabled: true,
        forced: true,
        has_policy: true,
        has_tenant_id: true,
      });
  });

  it("assistant_platform_guides is global by design (platform tours, code-enforced access): no tenant, no RLS", async () => {
    const s = await rlsState(await getOrm());
    expect(s.get("assistant_platform_guides")).toMatchObject({
      enabled: false,
      has_tenant_id: false,
    });
  });

  it("assistant_ai_client_blocks is global by design (the operator's app block list, code-enforced): no tenant, no RLS", async () => {
    const s = await rlsState(await getOrm());
    expect(s.get("assistant_ai_client_blocks")).toMatchObject({
      enabled: false,
      has_tenant_id: false,
    });
  });

  it("assistant_ai_policy_ceilings is global by design (an organization spans academies, code-enforced access): no tenant, no RLS", async () => {
    const s = await rlsState(await getOrm());
    expect(s.get("assistant_ai_policy_ceilings")).toMatchObject({
      enabled: false,
      has_tenant_id: false,
    });
  });

  it("assistant_channel_routes is global by design (ACA-2718: ids and a hash, code-enforced access): tenant id, no RLS", async () => {
    const s = await rlsState(await getOrm());
    expect(s.get("assistant_channel_routes")).toMatchObject({
      enabled: false,
      has_tenant_id: true,
    });
  });

  it("entities and migrations agree", async () => {
    expect(await schemaDrift(await getOrm())).toBe("");
  });
});

describe("known_tenants backfill (migration 3, review F5)", () => {
  it("adds every academy that has saved prompts, waitlist entries or drafts", async () => {
    const orm = await getOrm();
    const tenant = newPublicId("tenant");
    const uuid = fromPublicId("tenant", tenant);
    // A draft written before known_tenants was kept for it (as before this migration).
    await withTenant(orm, { tenantID: tenant }, (em) =>
      em.execute(
        `INSERT INTO ai_drafts (id, tenant_id, asker_id, capability, locale, status, checks, model, created_at)
         VALUES (?::uuid, ?::uuid, ?::uuid, 'test', 'en', 'generated', '[]', 'test-model', now())`,
        [
          fromPublicId("aiDraft", newPublicId("aiDraft")),
          uuid,
          fromPublicId("user", newPublicId("user")),
        ],
      ),
    );
    const conn = orm.em.fork().getConnection();
    const known = async () =>
      (
        await conn.execute<{ n: number }[]>(
          "SELECT count(*)::int AS n FROM known_tenants WHERE tenant_id = ?",
          [uuid],
        )
      )[0]!.n;
    expect(await known()).toBe(0);
    const sql = readFileSync(
      join(__dirname, "../database/migrations", "3_known_tenants_backfill.up.sql"),
      "utf8",
    );
    await conn.execute(sql);
    expect(await known()).toBe(1);
    await conn.execute(sql); // idempotent
    expect(await known()).toBe(1);
  });
});
