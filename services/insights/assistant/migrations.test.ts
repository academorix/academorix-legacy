import { describe, expect, it } from "vitest";

import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { getOrm } from "./orm";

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
  "assistant_saved_guides",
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

  it("entities and migrations agree", async () => {
    expect(await schemaDrift(await getOrm())).toBe("");
  });
});
