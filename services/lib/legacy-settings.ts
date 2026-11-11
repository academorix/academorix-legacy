import { settings } from "~encore/clients";

/*
 * Row 2.8 moved each module's settings into the Settings Service; the move deletes the academy's
 * former row once its values are copied. Launch batch G keeps the move and switches the delete
 * off: nothing is deleted until the owner turns on the platform key
 * `platform.legacySettings.delete.enabled` (operators only, default off). While it is off a
 * module copies the values, reads them from the Settings Service and leaves the former row in
 * place; a copy is idempotent (a key the academy already saved is never overwritten), so a row
 * that stays is harmless.
 */

const SWITCH = "platform.legacySettings.delete.enabled";

/** Whether a moved academy's former settings row may be deleted; off when settings can't answer. */
export async function legacySettingsDeleteOn(tenantId: string): Promise<boolean> {
  try {
    const { entries } = await settings.tenantValuesInternal({ tenantId, prefix: "platform." });
    return entries.find((e) => e.key === SWITCH)?.value === true;
  } catch {
    return false;
  }
}
