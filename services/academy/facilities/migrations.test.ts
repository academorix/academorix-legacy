import { migrationsSuite } from "../../lib/testing/migrations";
import { getOrm } from "./orm";

/* Facilities migrations, written with migrationsSuite (lib/testing/migrations.ts). */
migrationsSuite({
  name: "facilities",
  orm: getOrm,
  tenantTables: [
    "facility_profiles",
    "facility_blocks",
    "facility_bookings",
    "facility_settings",
    "facility_hire_series",
    "venue_models",
    "venue_versions",
  ],
  // Every facilities table is tenant-owned: none is left without RLS.
  globalTables: [],
});
