import { describe, expect, it } from "vitest";

import { rlsState, schemaDrift } from "@academorix/backend-kit/schema-checks";
import { getOrm } from "../database/orm";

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
      "venue_tours",
      "venue_planned_cameras",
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
      "space_price_suggestions",
      "hire_packages",
      "hire_package_sales",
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
    // global by design: the academies the hirer-contact retention job visits (ids only) and its run record
    // (counts only, no tenant) (ACA-749), and the venue recorder's credential hashes keyed by academy (ACA-2832)
    const GLOBAL = ["hire_known_tenants", "hire_contact_retention_runs", "recorder_keys"];
    expect(
      [...s.values()].filter((t) => !t.enabled && !GLOBAL.includes(t.table)).map((t) => t.table),
    ).toEqual([]);
    for (const t of GLOBAL) expect(s.get(t)?.enabled, t).toBe(false);
  });

  it("entities and migrations agree", async () => {
    expect(await schemaDrift(await getOrm())).toBe("");
  });
});
