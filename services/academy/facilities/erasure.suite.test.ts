import { fromPublicId } from "@academorix/db";

import { erasureSuite } from "../../lib/testing/erasure";
import { onTenantErasure } from "./erasure";
import { getOrm } from "./orm";

/*
 * The same cases as erasure.test.ts, written with erasureSuite (lib/testing/erasure.ts): `due`
 * hard-deletes the academy's rows (and only them); `requested` / `cancelled` change nothing; a
 * redelivery is a no-op.
 */
erasureSuite({
  name: "facilities (suite)",
  orm: getOrm,
  handler: onTenantErasure,
  table: "facility_settings",
  seed: (em, tenantId) =>
    em.execute(
      `INSERT INTO facility_settings (tenant_id, public_booking_enabled, currency, version, updated_at)
       VALUES (?::uuid, false, 'BHD', 1, now()) ON CONFLICT DO NOTHING`,
      [fromPublicId("tenant", tenantId)],
    ),
});
