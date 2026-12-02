import { rlsState } from "@academorix/backend-kit/schema-checks";
import { describe, expect, it } from "vitest";

import { getOrm } from "../database/orm";

/*
 * Highlight reel tables (migration 4_highlights): tenant-owned, RLS enabled + forced with a tenant
 * policy; no clip, frame or URL column (the clips are private file slots referenced by id).
 */

const TABLES = ["video_highlight_reels", "video_highlight_clips", "video_highlight_people"];

describe("video-analysis highlight migrations", () => {
  it("every highlight table has RLS enabled + forced with a tenant policy", async () => {
    const s = await rlsState(await getOrm());
    for (const t of TABLES)
      expect({ table: t, ...s.get(t) }).toMatchObject({
        table: t,
        enabled: true,
        forced: true,
        has_policy: true,
        has_tenant_id: true,
      });
  });

  it("no binary, frame, face or URL column", async () => {
    const orm = await getOrm();
    const cols = await orm.em
      .fork()
      .getConnection()
      .execute<{ column_name: string; data_type: string }[]>(
        `SELECT column_name, data_type FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name LIKE 'video_highlight_%'`,
      );
    expect(cols.length).toBeGreaterThan(20);
    for (const c of cols) {
      expect(c.data_type).not.toBe("bytea");
      expect(c.column_name).not.toMatch(/face|embedding|frame|image|crop|photo|url|name/);
    }
  });
});
