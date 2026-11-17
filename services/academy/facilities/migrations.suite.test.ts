import { migrationsSuite } from "../../lib/testing/migrations";
import { getOrm } from "./orm";

/* The same cases as migrations.test.ts, written with migrationsSuite (lib/testing/migrations.ts). */
migrationsSuite({
  name: "facilities (suite)",
  orm: getOrm,
  tenantTables: [
    "facility_profiles",
    "facility_blocks",
    "facility_bookings",
    "facility_settings",
    "facility_hire_series",
  ],
  // Every facilities table is tenant-owned: none is left without RLS.
  globalTables: [],
});
