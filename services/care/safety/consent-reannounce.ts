import { PHOTO_REASK_SETTING } from "@academorix/domain";
import { toPublicId, withTenant } from "@academorix/db";
import { warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";

import { settingsChanged, type SettingsChangedV1 } from "../../platform/settings/src/infra/topics";
import {
  dropConsentPolicy,
  unversionedPhotoPolicy,
} from "./src/modules/safety_admin/services/consent-policy.service";
import { AthleteRow } from "./src/database/entities/entities";
import { announceConsent } from "./src/modules/family_safety/actions/family.action";
import { getOrm } from "./src/database/orm";
import { consentEntries, consentSet } from "./src/modules/read_model/functions/views.function";
import type { ConsentSetWire } from "./src/modules/safety/functions/wire.function";

/*
 * D4 (ACA-2584, R5 / ACA-1883): consumers that keep the photo answer (people's mirror, the athlete
 * snapshot, community) keep the RESOLVED answer: in force under the academy's re-ask policy, with
 * the time an unversioned yes stops counting. That answer changes without anyone deciding anything
 * when the academy turns `consent.photo.reaskUnversioned` on or off, so on that change the photo
 * answer of every athlete of the academy is read again with the new policy and announced again.
 * A platform-wide change does the same for each academy safety knows.
 *
 * Bounded: athletes in pages of PAGE, at most MAX_ATHLETES per academy and MAX_TENANTS academies per
 * platform change, in one delivery; whatever is past the bound is logged (ids and counts only) and
 * caught by the next answer or setting change. Each announcement carries the time it was read
 * (`resolvedAt`), so a consumer keeps it over the older one with the same decisions.
 */

const PAGE = 200;
const MAX_ATHLETES = 20_000;
const MAX_TENANTS = 500;

/** Announce one academy's photo answers again under its current policy. Exported for tests. */
export async function reannouncePhotoConsents(
  tenantId: string,
): Promise<{ athletes: number; announced: number; complete: boolean }> {
  dropConsentPolicy(tenantId);
  const policy = await unversionedPhotoPolicy(tenantId);
  const orm = await getOrm();
  let after: string | null = null;
  let athletes = 0;
  let announced = 0;
  for (;;) {
    const cursor: string | null = after;
    const page: { id: string; set: ConsentSetWire }[] = await withTenant(
      orm,
      { tenantID: tenantId },
      async (em) => {
        const xs = await em.find(AthleteRow, cursor === null ? {} : { id: { $gt: cursor } }, {
          orderBy: { id: "asc" },
          limit: PAGE,
        });
        const entries = await consentEntries(
          em,
          xs.map((x) => x.id),
        );
        return xs.map((x) => ({ id: x.id, set: consentSet(entries, x.id, x, policy) }));
      },
    );
    const resolvedAt = new Date().toISOString();
    for (const p of page)
      if (await announceConsent(tenantId, p.id, "photo", p.set, resolvedAt)) announced++;
    athletes += page.length;
    const last = page.at(-1);
    if (page.length < PAGE || last === undefined) return { athletes, announced, complete: true };
    if (athletes >= MAX_ATHLETES) {
      warn("safety: photo consent re-announcement stopped at its bound", { tenantId, athletes });
      return { athletes, announced, complete: false };
    }
    after = last.id;
  }
}

/** The academies safety knows (global table, ids only), at most MAX_TENANTS. */
async function knownTenants(): Promise<string[]> {
  const conn = (await getOrm()).em.fork().getConnection();
  const rows = await conn.execute<{ tenant_id: string }[]>(
    "SELECT tenant_id::text AS tenant_id FROM known_tenants ORDER BY tenant_id LIMIT ?",
    [MAX_TENANTS],
  );
  return rows.map((r) => toPublicId("tenant", r.tenant_id));
}

/** `settings-changed` → the photo answers announced again on a re-ask change. Exported for tests. */
export async function onPhotoReaskChanged(e: SettingsChangedV1): Promise<void> {
  if (e.key !== PHOTO_REASK_SETTING) return;
  const tenants = e.tenantId === null ? await knownTenants() : [e.tenantId];
  for (const tenantId of tenants) {
    try {
      await reannouncePhotoConsents(tenantId);
    } catch (err) {
      // Ids and the error class only; the next delivery of a change tries again.
      warn("safety: photo consent re-announcement failed", {
        tenantId,
        error: err instanceof Error ? err.name : "unknown",
      });
    }
  }
}

export const _consentReannounce = new Subscription(settingsChanged, "safety-consent-reannounce", {
  handler: onPhotoReaskChanged,
});
