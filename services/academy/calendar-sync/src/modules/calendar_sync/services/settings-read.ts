import { fromPublicId, withTenant } from "@academorix/db";
import { settings } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { legacySettingsDeleteOn } from "../../../../../../lib/legacy-settings";
import { getOrm } from "../../../database/orm";

/*
 * The member's calendar overlay switch lives in the Settings Service (spec 049, row 2.8): the
 * user-scope key `calendar.overlay.enabled` (per academy), declared in ./settings-definitions.ts.
 * Read and written as the caller (user and academy from AuthData, never the request).
 *
 * The data move: a member's former `calendar_prefs` row is copied into the key on their first
 * read or write in an academy, then deleted. The copy uses a fixed Idempotency-Key per member
 * and academy, so two racing reads move it once.
 */

export const OVERLAY_KEY = "calendar.overlay.enabled";

/** Copy the caller's former `calendar_prefs` row into the setting, then drop it. */
async function moveLegacyRow(a: AuthData): Promise<void> {
  const orm = await getOrm();
  const user = fromPublicId("user", a.userID);
  const row = await withTenant(orm, a, async (em) => {
    const [r] = await em.execute<{ overlay_enabled: boolean }[]>(
      `SELECT overlay_enabled FROM calendar_prefs WHERE user_id = ?::uuid`,
      [user],
    );
    return r ?? null;
  });
  if (!row || !a.tenantID) return;
  // Launch batch G: the delete is off until the owner turns it on
  // (`platform.legacySettings.delete.enabled`). While it is off the row stays, so it is copied
  // only while the member has no saved value of their own (row version 0).
  const drop = await legacySettingsDeleteOn(
    (req) => settings.tenantValuesInternal(req),
    a.tenantID,
  );
  if (!drop) {
    const { entries } = await settings.effectiveInternal({ scope: "user" });
    if ((entries.find((e) => e.key === OVERLAY_KEY)?.rowVersion ?? 0) > 0) return;
  }
  await settings.putValue({
    idempotencyKey: `calendar-prefs-move-${a.tenantID}-${a.userID}`,
    scope: "user",
    key: OVERLAY_KEY,
    value: row.overlay_enabled,
  });
  if (drop)
    await withTenant(orm, a, async (em) => {
      await em.execute(`DELETE FROM calendar_prefs WHERE user_id = ?::uuid`, [user]);
    });
}

/** Whether the caller shows connected coaches' busy blocks on the agenda (default on). */
export async function overlayEnabled(a: AuthData): Promise<boolean> {
  await moveLegacyRow(a);
  const { entries } = await settings.effectiveInternal({ scope: "user" });
  const v = entries.find((e) => e.key === OVERLAY_KEY)?.value;
  return typeof v === "boolean" ? v : true;
}

/** Save the caller's overlay switch. */
export async function setOverlayEnabled(
  a: AuthData,
  value: boolean,
  idempotencyKey: string,
): Promise<void> {
  await moveLegacyRow(a);
  await settings.putValue({ idempotencyKey, scope: "user", key: OVERLAY_KEY, value });
}
