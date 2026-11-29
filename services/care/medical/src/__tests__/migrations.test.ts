import { describe, expect, it } from "vitest";

import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { getOrm } from "../database/orm";

describe("medical migrations", () => {
  it("every table is tenant-owned with RLS enabled + forced — nothing is global", async () => {
    const s = await rlsState(await getOrm());
    for (const t of [
      "cards",
      "profiles",
      "clinical_notes",
      "injuries",
      "injury_entries",
      "clearances",
      "clearance_reminders",
      "card_prompts",
    ])
      expect(s.get(t), t).toMatchObject({
        enabled: true,
        forced: true,
        has_policy: true,
        has_tenant_id: true,
      });
    expect([...s.values()].filter((t) => !t.enabled)).toEqual([]);
  });

  it("clinical notes carry the restrictive medical-staff policy", async () => {
    const rows = await (
      await getOrm()
    ).em
      .fork()
      .getConnection()
      .execute<{ permissive: string }[]>(
        "SELECT permissive FROM pg_policies WHERE policyname IN ('clinical_notes_medical_only', 'injury_entries_clinical_only')",
      );
    expect(rows.map((r) => r.permissive)).toEqual(["RESTRICTIVE", "RESTRICTIVE"]);
  });

  it("entities and migrations agree", async () => {
    expect(await schemaDrift(await getOrm())).toBe("");
  });
});
