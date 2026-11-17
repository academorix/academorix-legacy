import { withTenant } from "@academorix/db";

import type { StaffChangedV1 } from "../../platform/tenancy/events";
import { StaffLinkRow } from "./entities";
import { getOrm } from "./orm";

/*
 * The staff read model, fed by `tenancy.staff-changed` (the subscription is generated into
 * subscriptions.ts from service.declaration.ts; this is its handler).
 */

/**
 * `tenancy.staff-changed` → the user ↔ staff link. A staff record belongs to one login; `left` drops its link.
 */
export async function onStaffChanged(msg: StaffChangedV1): Promise<void> {
  if (msg.version !== 1) return;
  const s = msg.staff;
  await withTenant(await getOrm(), { tenantID: msg.tenantId }, async (em) => {
    await em.nativeDelete(StaffLinkRow, { staffId: s.staffId as never });
    if (msg.kind === "saved" && s.userId)
      em.create(StaffLinkRow, {
        userId: s.userId as never,
        staffId: s.staffId as never,
        tenantId: msg.tenantId as never,
        staffName: s.name,
        updatedAt: new Date(),
      });
    await em.flush();
  });
}
