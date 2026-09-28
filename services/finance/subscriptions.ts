import { fromPublicId, withTenant } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";

import { attendanceSubmitted } from "../attendance/events";
import { getOrm } from "./orm";

/** attendance.attendance-submitted → the register read model (evidence a session was delivered). */
export const _registers = new Subscription(attendanceSubmitted, "finance-registers", {
  handler: async (msg) => {
    await withTenant(await getOrm(), { tenantID: msg.tenantId }, (em) =>
      em.execute(
        `INSERT INTO registers (tenant_id, event_id, state, updated_at)
         VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, now())
         ON CONFLICT (tenant_id, event_id) DO UPDATE SET state = EXCLUDED.state, updated_at = now()`,
        [fromPublicId("event", msg.eventId), msg.state],
      ),
    );
  },
});
