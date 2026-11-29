import { parseStoredStrip, serializeStoredStrip, type StoredStrip } from "./strip-model";

/*
 * The app strip's last answer on this device, per member and academy (`strip-model.ts`): a banner
 * id and a yes / no, never text. Storage can be blocked or empty (a private window): the strip then
 * waits like a first visit.
 */

const key = (userId: string, tenantId: string) => `academorix.console.strip.${userId}.${tenantId}`;

export function readStoredStrip(
  userId: string | null,
  tenantId: string | null,
): StoredStrip | null {
  if (!userId || !tenantId) return null;
  try {
    return parseStoredStrip(window.localStorage.getItem(key(userId, tenantId)));
  } catch {
    return null;
  }
}

export function writeStoredStrip(userId: string, tenantId: string, value: StoredStrip): void {
  try {
    window.localStorage.setItem(key(userId, tenantId), serializeStoredStrip(value));
  } catch {
    /* storage blocked: the next visit waits like a first one */
  }
}
