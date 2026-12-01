/**
 * messaging's migrations against Postgres (Encore suite): every tenant-owned table, the held
 * inbound replies of ACA-2889 included, has RLS ENABLE + FORCE with a tenant policy, and the
 * entities match the schema the migrations build.
 */
import { describe, expect, it } from "vitest";

import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { getOrm } from "../database/orm";

describe("messaging migrations", () => {
  it("every tenant-owned table has RLS enabled + forced with a tenant policy", async () => {
    const s = await rlsState(await getOrm());
    for (const t of [
      "threads",
      "thread_members",
      "messages",
      "message_hidden",
      "message_reports",
      "message_edits",
      "message_reactions",
      "message_reads",
      "message_links",
      "inbound_dead_letters",
    ])
      expect(s.get(t), t).toMatchObject({
        enabled: true,
        forced: true,
        has_policy: true,
        has_tenant_id: true,
      });
    expect([...s.values()].filter((t) => !t.enabled).map((t) => t.table)).toEqual([
      "known_tenants",
    ]);
  });

  it("entities and migrations agree", async () => {
    expect(await schemaDrift(await getOrm())).toBe("");
  });
});
