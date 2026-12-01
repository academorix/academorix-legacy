/*
 * ACA-2764: backup codes handed back with a new passkey travel to the backup-codes screen in memory
 * only. A code never goes into a route parameter, storage, a log or a test id: the screen that adds
 * the passkey holds them here, the backup-codes screen takes them once and shows them once.
 */

let held: readonly string[] = [];

/** Keep freshly issued codes for the backup-codes screen (replaces any earlier ones). */
export function holdBackupCodes(codes: readonly string[]): void {
  held = [...codes];
}

/** The held codes, once: a second call answers nothing. */
export function takeHeldBackupCodes(): readonly string[] {
  const out = held;
  held = [];
  return out;
}
