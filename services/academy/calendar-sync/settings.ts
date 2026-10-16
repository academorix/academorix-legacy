import { fromPublicId, uuidv7, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { settings } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { getOrm } from "./orm";

/*
 * A member's console overlay preference is the user-scope key `calendar.overlayEnabled` of the
 * Settings Service (spec 049, task 9; ./settings-definitions.ts), per academy and per person.
 * Both calls run as the member (their AuthData travels with the request); a member can only
 * ever read or write their own value there.
 *
 * The member's former `calendar_prefs` row is copied there on their first read and deleted:
 * the write uses a fixed idempotency key per (academy, member), so two reads racing move it
 * once and a stale row can never overwrite a value saved since.
 */
const KEY = "calendar.overlayEnabled";

type Caller = AuthData & { tenantID: string };

async function moveLegacyPref(em: EntityManager, a: Caller): Promise<void> {
  const tenantUuid = fromPublicId("tenant", a.tenantID);
  const userUuid = fromPublicId("user", a.userID);
  const [row] = await em.execute<{ overlay_enabled: boolean }[]>(
    `SELECT overlay_enabled FROM calendar_prefs WHERE tenant_id = ?::uuid AND user_id = ?::uuid`,
    [tenantUuid, userUuid],
  );
  if (!row) return;
  await settings.putValue({
    idempotencyKey: `move-calendar-prefs:${a.tenantID}:${a.userID}`,
    scope: "user",
    key: KEY,
    value: row.overlay_enabled,
  });
  // Its own committed step: the write above is already committed in settings.
  await withTenant(await getOrm(), a, (own) =>
    own.execute(`DELETE FROM calendar_prefs WHERE tenant_id = ?::uuid AND user_id = ?::uuid`, [
      tenantUuid,
      userUuid,
    ]),
  );
}

/** Whether the caller's agenda shows connected coaches' busy blocks (default: on). */
export async function readOverlay(em: EntityManager, a: Caller): Promise<boolean> {
  await moveLegacyPref(em, a);
  const entry = await settings.effectiveValue({ key: KEY, scope: "user" });
  return entry.value !== false;
}

/** Save the caller's own overlay preference. */
export async function writeOverlay(
  a: Caller,
  enabled: boolean,
  idempotencyKey: string | undefined,
): Promise<void> {
  await settings.putValue({
    idempotencyKey: idempotencyKey ? `${idempotencyKey}:overlay` : uuidv7(),
    scope: "user",
    key: KEY,
    value: enabled,
  });
}
