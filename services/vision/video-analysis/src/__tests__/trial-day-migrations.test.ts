import { rlsState } from "@academorix/backend-kit/schema-checks";
import { describe, expect, it } from "vitest";

import { getOrm } from "../database/orm";

/*
 * Trial-day tables (migration 5_trial_day): tenant-owned, RLS enabled + forced with a tenant
 * policy; no clip, frame, face, URL or name column (clips are private file slots referenced by id;
 * trialists' names stay in people).
 */

const TABLES = [
  "video_trial_sessions",
  "video_trial_tracks",
  "video_trial_metrics",
  "video_trial_assessments",
  "video_trial_clips",
  "video_trial_settings",
];

describe("video-analysis trial-day migrations", () => {
  it("every trial-day table has RLS enabled + forced with a tenant policy", async () => {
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

  it("no binary, frame, face, URL or name column", async () => {
    const orm = await getOrm();
    const cols = await orm.em
      .fork()
      .getConnection()
      .execute<{ column_name: string; data_type: string }[]>(
        `SELECT column_name, data_type FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name LIKE 'video_trial_%'`,
      );
    expect(cols.length).toBeGreaterThan(40);
    for (const c of cols) {
      expect(c.data_type).not.toBe("bytea");
      expect(c.column_name).not.toMatch(/face|embedding|frame|image|crop|photo|url|name|birth/);
    }
  });
});
