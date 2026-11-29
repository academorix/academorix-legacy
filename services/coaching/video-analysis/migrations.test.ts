import { describe, expect, it } from "vitest";

import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { getOrm } from "./orm";

const TENANT_TABLES = [
  "video_matches",
  "video_jobs",
  "video_track_identities",
  "video_events",
  "video_player_metrics",
  "video_track_heatmaps",
  "video_venue_calibrations",
  "video_track_paths",
  // trial-day assessment (5_trial_day; trial-day-migrations.test.ts checks them in full)
  "video_trial_sessions",
  "video_trial_tracks",
  "video_trial_metrics",
  "video_trial_assessments",
  "video_trial_clips",
  "video_trial_settings",
  // skills challenges (6_skills.up.sql)
  "skill_challenges",
  "skill_attempts",
  // the Doha face-blur pass before any GPU job (12_video_blurs.up.sql)
  "video_blurs",
  // match data for the Vision analytics (13_match_data.up.sql; match-data.test.ts proves the rules)
  "video_match_periods",
  "video_period_metrics",
  "video_tags",
  "video_tag_marks",
  "video_playlists",
  "video_playlist_items",
];

describe("video-analysis migrations", () => {
  it("every tenant-owned table has RLS enabled + forced with a tenant policy", async () => {
    const s = await rlsState(await getOrm());
    for (const t of TENANT_TABLES)
      expect({ table: t, ...s.get(t) }).toMatchObject({
        table: t,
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
    expect(global).toEqual(["known_tenants"]);
  });

  it("no frames, images, faces or video in the database: no binary or face column", async () => {
    const orm = await getOrm();
    const cols = await orm.em
      .fork()
      .getConnection()
      .execute<{ table_name: string; column_name: string; data_type: string }[]>(
        `SELECT table_name, column_name, data_type FROM information_schema.columns
          WHERE table_schema = 'public'
            AND (table_name LIKE 'video_%' OR table_name LIKE 'skill_%')`,
      );
    expect(cols.length).toBeGreaterThan(0);
    for (const c of cols) {
      expect(c.data_type).not.toBe("bytea");
      expect(c.column_name).not.toMatch(/face|embedding|frame|image|crop|photo|url/);
    }
  });

  it("entities and migrations agree", async () => {
    expect(await schemaDrift(await getOrm())).toBe("");
  });
});
