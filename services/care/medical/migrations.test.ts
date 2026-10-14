import { describe, expect, it } from "vitest";

import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { getOrm } from "./orm";

describe("medical migrations", () => {
  it("every table is tenant-owned with RLS enabled + forced — nothing is global", async () => {
    const s = await rlsState(await getOrm());
    for (const t of ["cards", "profiles", "clinical_notes", "injuries", "clearances"])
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
        "SELECT permissive FROM pg_policies WHERE tablename = 'clinical_notes' AND policyname = 'clinical_notes_medical_only'",
      );
    expect(rows[0]?.permissive).toBe("RESTRICTIVE");
  });

  it("entities and migrations agree", async () => {
    expect(await schemaDrift(await getOrm())).toBe("");
  });
});
