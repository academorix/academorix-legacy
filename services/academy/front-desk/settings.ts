import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { settings } from "~encore/clients";

import { createModuleSettings, tenantUuidOf } from "../../lib/module-settings";
import { getOrm } from "./orm";

/*
 * The desk's one academy setting — commerce's walk-in POS payer — is the
 * `frontDesk.walkInPayerUserId` key of the Settings Service (spec 049, task 9;
 * ./settings-definitions.ts). The academy's former `desk_settings` row is copied there on its
 * first read and deleted (lib/module-settings.ts).
 */
interface Stored {
  /** `usr_…`, "" until commerce has been asked. */
  walkInPayerUserId: string;
}

const store = createModuleSettings<Stored>({
  module: "frontDesk",
  fields: ["walkInPayerUserId"],
  defaults: () => ({ walkInPayerUserId: "" }),
  port: {
    // Encore wants the client called here, not passed around.
    tenantValuesInternal: (r) => settings.tenantValuesInternal(r),
    importLegacyOverrides: (r) => settings.importLegacyOverrides(r),
  },
  systemActor: "system:front-desk-move",
  legacy: {
    async peek(em) {
      const [row] = await em.execute<{ walk_in_payer_user_id: string }[]>(
        `SELECT walk_in_payer_user_id::text AS walk_in_payer_user_id FROM desk_settings
          WHERE tenant_id = ?::uuid`,
        [tenantUuidOf(em)],
      );
      return row
        ? {
            values: { walkInPayerUserId: toPublicId("user", row.walk_in_payer_user_id) },
            updatedBy: null,
          }
        : null;
    },
    async drop(tenantId) {
      await withTenant(await getOrm(), { tenantID: tenantId }, (own) =>
        own.execute(`DELETE FROM desk_settings WHERE tenant_id = ?::uuid`, [tenantUuidOf(own)]),
      );
    },
  },
});

/** The remembered walk-in payer (`usr_…`), or null when commerce has not been asked yet. */
export async function readWalkInPayer(
  em: EntityManager,
): Promise<{ userId: string | null; snapshot: Awaited<ReturnType<typeof store.read>> }> {
  const snapshot = await store.read(em);
  return { userId: snapshot.values.walkInPayerUserId || null, snapshot };
}

/** Remember `userId` as the walk-in payer, recorded as `by` (`usr_…`). */
export async function rememberWalkInPayer(
  em: EntityManager,
  snapshot: Awaited<ReturnType<typeof store.read>>,
  userId: string,
  by: string,
): Promise<void> {
  fromPublicId("user", userId); // a malformed id answers invalid_argument, not a stored value
  await store.write(em, snapshot, { walkInPayerUserId: userId }, by);
}
