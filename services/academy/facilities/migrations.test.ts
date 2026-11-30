import { describe, expect, it } from "vitest";

import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { getOrm } from "./orm";

describe("facilities migrations", () => {
  it("every tenant-owned table has RLS enabled + forced with a tenant policy", async () => {
    const s = await rlsState(await getOrm());
    for (const t of [
      "facility_profiles",
      "facility_blocks",
      "facility_bookings",
      "facility_settings",
      "facility_hire_series",
      "venue_models",
      "venue_versions",
      "hire_terms",
      "hire_extras",
      "hire_quotes",
      "hire_quote_counters",
      "venue_recorder_codes",
      "venue_recorders",
      "recorder_found_cameras",
      "venue_cameras",
      "camera_session_recording",
      "camera_arm_leases",
      "camera_recordings",
      "camera_live_views",
      "camera_live_inputs",
      "camera_phone_codes",
      "camera_stream_inputs",
      "camera_stream_windows",
      "camera_stream_retired",
      "camera_stream_arm_intents",
    ])
      expect(s.get(t), t).toMatchObject({
        enabled: true,
        forced: true,
        has_policy: true,
        has_tenant_id: true,
      });
  });

  it("the only table without RLS is the recorder's global key table (hashes and ids, code-enforced)", async () => {
    const s = await rlsState(await getOrm());
    expect([...s.values()].filter((t) => !t.enabled).map((t) => t.table)).toEqual([
      "recorder_keys",
    ]);
  });

  it("entities and migrations agree", async () => {
    expect(await schemaDrift(await getOrm())).toBe("");
  });
});
