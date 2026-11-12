/*
 * Row 2.8 moved each module's settings into the Settings Service; the move deletes the academy's
 * former row once its values are copied. Launch batch G keeps the move and switches the delete
 * off: nothing is deleted until the owner turns on the platform key
 * `platform.legacySettings.delete.enabled` (operators only, default off). While it is off a
 * module copies the values, reads them from the Settings Service and leaves the former row in
 * place.
 *
 * The caller passes `settings.tenantValuesInternal` itself: Encore attributes a `~encore/clients`
 * call to the service whose file makes it, so this file can't import the client.
 */

const SWITCH = "platform.legacySettings.delete.enabled";

/** `settings.tenantValuesInternal`, passed by the calling service. */
export type ReadTenantValues = (req: {
  tenantId: string;
  prefix: string;
}) => Promise<{ entries: { key: string; value: unknown; rowVersion: number }[] }>;

/** Whether a moved academy's former settings row may be deleted; off when settings can't answer. */
export async function legacySettingsDeleteOn(
  read: ReadTenantValues,
  tenantId: string,
): Promise<boolean> {
  try {
    const { entries } = await read({ tenantId, prefix: "platform." });
    return entries.find((e) => e.key === SWITCH)?.value === true;
  } catch {
    return false;
  }
}

/**
 * While the delete is off the former row stays, so a move would run again on the next read: keep
 * only the rows whose key the academy has not saved in the Settings Service yet (row version 0),
 * so a value saved since the first copy is never overwritten by the former row.
 */
export async function unsavedLegacyRows<R extends { key: string }>(
  read: ReadTenantValues,
  tenantId: string,
  prefixes: readonly string[],
  rows: readonly R[],
): Promise<R[]> {
  if (!rows.length) return [];
  const saved = new Set<string>();
  for (const prefix of prefixes) {
    const { entries } = await read({ tenantId, prefix });
    for (const e of entries) if (e.rowVersion > 0) saved.add(e.key);
  }
  return rows.filter((r) => !saved.has(r.key));
}
