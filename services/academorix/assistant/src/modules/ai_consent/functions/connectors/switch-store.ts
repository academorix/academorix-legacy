import { withTenant } from "@academorix/db";
import { randomUUID } from "node:crypto";

import { AssistantConnectorSwitchRow } from "../../../../database/entities/entities";
import { getOrm } from "../../../../database/orm";

/*
 * The academy's own switch for staff connector grants (ACA-2716): one row per academy in
 * assistant_connector_switches (21_connector_grants_v2.up.sql), RLS by tenant. No row = off, the
 * default. Only staff-switch.ts writes it (the academy owner); layers.ts reads it on every use.
 * The tenant is always the caller's session academy.
 */

export interface StaffSwitchState {
  on: boolean;
  /** When it last changed; null = never set (off). */
  changedAt: Date | null;
}

/** The academy's staff switch as stored. */
export async function staffSwitchState(tenantID: string): Promise<StaffSwitchState> {
  const r = await withTenant(await getOrm(), { tenantID }, (em) =>
    em.findOne(AssistantConnectorSwitchRow, { tenantId: tenantID }),
  );
  return r ? { on: r.staffOn, changedAt: r.changedAt } : { on: false, changedAt: null };
}

/** Whether the academy's owner turned staff connector grants on. */
export async function staffSwitchOn(tenantID: string): Promise<boolean> {
  return (await staffSwitchState(tenantID)).on;
}

/** Sets the academy's staff switch; answers the state before the change. */
export async function putStaffSwitch(
  tenantID: string,
  on: boolean,
  now: Date,
): Promise<StaffSwitchState> {
  return withTenant(await getOrm(), { tenantID }, async (em) => {
    const r = await em.findOne(AssistantConnectorSwitchRow, { tenantId: tenantID });
    const before: StaffSwitchState = r
      ? { on: r.staffOn, changedAt: r.changedAt }
      : { on: false, changedAt: null };
    if (r) {
      if (r.staffOn !== on) {
        r.staffOn = on;
        r.changedAt = now;
      }
    } else {
      em.create(AssistantConnectorSwitchRow, {
        id: randomUUID(),
        tenantId: tenantID,
        staffOn: on,
        changedAt: now,
      });
    }
    await em.flush();
    return before;
  });
}
